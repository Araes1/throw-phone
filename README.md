# Throw, phone page

The page a phone opens when it scans a code in Throw, a video mapping app for the Mac. The phone becomes a camera for the
wall or the remote of the session.

- It is only static files. This server never receives a picture, a name or an order.
- The phone talks to the Mac directly, over the local network, in an encrypted WebRTC channel.
- What the code carries goes after `#`, which browsers do not send. The page removes it from the address at once and
  keeps it nowhere. Each code works once, for two minutes, and the person at the Mac has to allow the phone.
- No analytics, no cookies, no third parties, no microphone.

The font is Archivo, under the SIL Open Font License (`archivo-OFL.txt`).
