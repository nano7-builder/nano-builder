# AirPods volume fix

`patches/vol.diff` adds a small fix to the n7airpods resident modules (the code NanoApps keeps loaded on the iPod).
`tools/vendor_n7airpods.sh` applies it when it builds the runtime that ships with the AirPods app.

## Problem
AirPods Pro 3 that were set up on an iPhone pair with an iPod nano 7G and show as connected, but play no sound.

## Cause
The nano's Bluetooth log shows that when the AirPods connect, they report their own (AVRCP "absolute") volume as 0.
The nano receives these reports but never sends a volume command back. Its volume buttons only scale its own output,
so the result is silence. Swiping up on the AirPods stem raises their volume, and the audio is fine from then on.

## Fix
- The resident watches the firmware's own Bluetooth log messages for the "absolute volume" report made right after a
  connect.
- If that first report is 0, it sends the standard AVRCP SetAbsoluteVolume command (PDU 0x50, about 50%) once,
  through the firmware's existing AVRCP send routine.
- The firmware already has the code to build and send AVRCP commands, but its command builder has no case for 0x50.
  So the payload is prepared by hand: company ID `00 19 58`, PDU `50`, packet type `00`, length `00 01`, volume.

Firmware addresses used (software 1.1.2 / 39A10023 only):
- AVRCP vendor-dependent send: `0x080f0949`
- Log format strings matched: `0x0877cba4` (registering for volume notifications) and `0x0877cc88` (volume report;
  the volume is the second argument)

The patch applies to n7airpods v0.1.0 on NanoApps `0c2bd81`. It was tested on a 2012 nano 7G with AirPods Pro 3.
It also carries an earlier experiment that made no difference to the silence: an extra fifth step in the AAP
handshake that tells the AirPods the iPod "owns" the connection. It's kept because the tested build included it.

## Credits
The AirPods control channel and resident modules are from [n7airpods](https://github.com/danfragoso/n7airpods)
(Danilo Fragoso, MIT), which runs on [NanoApps](https://github.com/nfzerox/NanoApps) (nfzerox and contributors, MIT).
The patch is a modification of n7airpods' files and keeps its licence.
