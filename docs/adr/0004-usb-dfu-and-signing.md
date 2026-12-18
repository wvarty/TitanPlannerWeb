# 0004. USB access for DFU, and the signatures of secure boot

Status: accepted, 2026-12-18.

## DFU: `usb` 3.3.1

Titan Planner (TP) talks to boards in DFU mode through LibUsbDotNet. Here the services process does, with `usb` (node-usb, MIT). Version 3 is written in Rust on `nusb`, comes built for macOS, Windows and Linux on arm64 and x64, and has the WebUSB interface, which `packages/core/src/firmware/dfu.ts` is written against.

Not chosen:

- WebUSB in the window. A flash would stop with its page, and the window must not work for longer than a moment. The DFU code would stay the same if this is ever wanted, because the interface is the same.
- `usb` 2, on libusb: no longer developed.
- The `dfu-util` program: another binary to build, sign and ship for each system, and its progress and errors are text.

On Windows a board in DFU mode needs the WinUSB driver, as with TP. Ours says so when the device can't be opened.

## Signatures: `@noble/curves` and `@noble/hashes` 2.5.0

Both are MIT, without dependencies, and audited. ArduPilot's secure boot uses monocypher, whose `crypto_sign` is EdDSA on curve 25519 **with BLAKE2b**. It isn't Ed25519, which hashes with SHA-512, so neither Node's `crypto` nor WebCrypto can make these signatures. TP signs with BouncyCastle's Ed25519, and a bootloader refuses that.

`@noble/curves` lets the hash be exchanged. 20 keys and signatures of ours were compared with those of ArduPilot's own `monocypher.cpp`, compiled for the purpose, and were the same.
