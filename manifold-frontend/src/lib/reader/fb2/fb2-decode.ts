import { READER_MESSAGES } from "@/lib/reader/messages"

function detectEncoding(bytes: Uint8Array): string {
  if (
    bytes.length >= 3 &&
    bytes[0] === 0xef &&
    bytes[1] === 0xbb &&
    bytes[2] === 0xbf
  ) {
    return "utf-8"
  }

  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return "utf-16le"
  }

  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return "utf-16be"
  }

  const length = Math.min(256, bytes.length)
  let header = ""

  for (let i = 0; i < length; i += 1) {
    const byte = bytes[i]
    header += byte < 128 ? String.fromCharCode(byte) : " "
  }

  const match = /encoding\s*=\s*["']([^"']+)["']/i.exec(header)
  return match?.[1]?.trim() || "utf-8"
}

export function decodeFb2Bytes(bytes: Uint8Array): Document {
  const label = detectEncoding(bytes)
  let decoder: TextDecoder

  try {
    decoder = new TextDecoder(label, { fatal: false })
  } catch {
    throw new Error(READER_MESSAGES.encodingUnsupported)
  }

  const xmlString = decoder.decode(bytes)
  const xmlDoc = new DOMParser().parseFromString(xmlString, "application/xml")
  const elements = Array.from(xmlDoc.getElementsByTagName("*"))

  if (elements.some((element) => element.localName === "parsererror")) {
    throw new Error(READER_MESSAGES.fb2Corrupt)
  }

  const root = xmlDoc.documentElement

  if (!root || root.localName !== "FictionBook") {
    throw new Error(READER_MESSAGES.fb2NotFb2)
  }

  return xmlDoc
}
