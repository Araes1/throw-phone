// Opens an encrypted channel to the Mac from what the QR code carries. Nothing is sent to the web server.
export function readInvitation(fragment) {
  const text = fragment.replace(/^#/, '');
  if (text.length !== 84) return null;
  let bytes;
  try { bytes = Uint8Array.from(atob(text.slice(0, 54).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)); } catch { return null; }
  if (bytes.length !== 40 || bytes[0] !== 1) return null;
  // Only the local network: a forged code cannot send a camera across the Internet.
  const [a, b] = [bytes[2], bytes[3]];
  if (!(a === 10 || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 169 && b === 254))) return null;
  return {
    role: bytes[1] === 2 ? 'control' : 'camera',
    address: Array.from(bytes.slice(2, 6)).join('.'),
    port: bytes[6] * 256 + bytes[7],
    fingerprint: Array.from(bytes.slice(8), b => b.toString(16).padStart(2, '0').toUpperCase()).join(':'),
    ufrag: text.slice(54, 60), secret: text.slice(60),
  };
}

export async function connect(invitation, name, { onState, onMessage }) {
  const pc = new RTCPeerConnection();
  const channel = pc.createDataChannel('link');
  const send = message => { if (channel.readyState === 'open') channel.send(JSON.stringify(message)); };
  let closed = false;
  const close = () => { if (closed) return; closed = true; pc.close(); onState('closed'); };
  channel.onopen = () => { send({ t: 'hello', k: invitation.secret, name }); onState('asking'); };
  channel.onclose = close;
  channel.onmessage = event => {
    const message = JSON.parse(event.data);
    if (message.t === 'approved') onState('approved'); else onMessage(message);
  };
  pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') close(); };
  await pc.setLocalDescription(await pc.createOffer());
  // The Mac answers like an ICE-lite server, so its side of the handshake is already known.
  await pc.setRemoteDescription({ type: 'answer', sdp: [
    'v=0', 'o=- 1 1 IN IP4 127.0.0.1', 's=-', 't=0 0', 'a=ice-lite', 'a=group:BUNDLE 0',
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0', 'a=mid:0',
    `a=ice-ufrag:${invitation.ufrag}`, `a=ice-pwd:${invitation.secret}`, `a=fingerprint:sha-256 ${invitation.fingerprint}`,
    'a=setup:active', 'a=sctp-port:5000', 'a=max-message-size:65536',
    `a=candidate:1 1 UDP 2122317823 ${invitation.address} ${invitation.port} typ host`, 'a=end-of-candidates', '',
  ].join('\r\n') });
  return { send, close };
}

// Sends one camera stream; the offer and the answer travel through the approved channel.
export async function sendCamera(stream, link, bitrate) {
  const pc = new RTCPeerConnection();
  for (const track of stream.getVideoTracks()) pc.addTransceiver(track, { direction: 'sendonly', streams: [stream] });
  await pc.setLocalDescription(await pc.createOffer());
  await new Promise(done => {
    if (pc.iceGatheringState === 'complete') return done();
    pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') done(); });
    setTimeout(done, 1500);
  });
  link.send({ t: 'offer', sdp: pc.localDescription.sdp });
  return {
    pc,
    async answer(sdp) {
      await pc.setRemoteDescription({ type: 'answer', sdp });
      const sender = pc.getSenders()[0], parameters = sender.getParameters();
      if (parameters.encodings && parameters.encodings.length) { parameters.encodings[0].maxBitrate = bitrate; await sender.setParameters(parameters); }
    },
    stop() { pc.close(); },
  };
}
