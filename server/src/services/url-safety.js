import { lookup as dnsLookup } from 'node:dns/promises'
import { isIP } from 'node:net'

const MAX_URL_LENGTH = 2048
const IPV4_RESTRICTED_CIDRS = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
]
const IPV6_RESTRICTED_CIDRS = [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
  ['64:ff9b::', 96],
]
const RESERVED_HOST_SUFFIXES = [
  '.localhost',
  '.local',
  '.internal',
  '.test',
  '.invalid',
  '.example',
  '.home.arpa',
  '.onion',
]
const IPV4_MAX = 0xffffffffn

export class UnsafeUrlError extends Error {
  constructor() {
    super('Product URL is invalid or targets a restricted address')
    this.name = 'UnsafeUrlError'
    this.statusCode = 400
  }
}

function parseIpv4(address) {
  return address
    .split('.')
    .reduce((value, octet) => value * 256n + BigInt(octet), 0n)
}

function parseIpv6(address) {
  let normalized = address.toLowerCase()

  if (normalized.includes('.')) {
    const lastColon = normalized.lastIndexOf(':')
    const prefix = normalized.slice(0, lastColon)
    const octets = normalized
      .slice(lastColon + 1)
      .split('.')
      .map(Number)
    const firstHextet = ((octets[0] << 8) | octets[1]).toString(16)
    const secondHextet = ((octets[2] << 8) | octets[3]).toString(16)
    normalized = `${prefix}:${firstHextet}:${secondHextet}`
  }

  const halves = normalized.split('::')
  if (halves.length > 2) return null

  const left = halves[0] ? halves[0].split(':') : []
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : []
  const missingHextets = 8 - left.length - right.length

  if ((halves.length === 1 && missingHextets !== 0) || missingHextets < 0) {
    return null
  }

  const hextets = [...left, ...Array(missingHextets).fill('0'), ...right]

  if (
    hextets.length !== 8 ||
    hextets.some((part) => !/^[0-9a-f]{1,4}$/.test(part))
  ) {
    return null
  }

  return hextets.reduce(
    (value, hextet) => (value << 16n) | BigInt(`0x${hextet}`),
    0n,
  )
}

function isInCidr(value, network, prefixLength, addressBits) {
  const shift = BigInt(addressBits - prefixLength)
  const mask = ((1n << BigInt(addressBits)) - 1n) ^ ((1n << shift) - 1n)
  return (value & mask) === (network & mask)
}

function isRestrictedIpv4(address) {
  const value = parseIpv4(address)

  return IPV4_RESTRICTED_CIDRS.some(([network, prefixLength]) =>
    isInCidr(value, parseIpv4(network), prefixLength, 32),
  )
}

function isRestrictedIpv6(address) {
  const value = parseIpv6(address)
  if (value === null) return true

  const mappedIpv4Network = parseIpv6('::ffff:0:0')
  if (isInCidr(value, mappedIpv4Network, 96, 128)) {
    const mappedIpv4 = Number(value & IPV4_MAX)
    const addressParts = [
      (mappedIpv4 >>> 24) & 255,
      (mappedIpv4 >>> 16) & 255,
      (mappedIpv4 >>> 8) & 255,
      mappedIpv4 & 255,
    ].join('.')
    return isRestrictedIpv4(addressParts)
  }

  const globalUnicastNetwork = parseIpv6('2000::')
  if (!isInCidr(value, globalUnicastNetwork, 3, 128)) return true

  return IPV6_RESTRICTED_CIDRS.some(([network, prefixLength]) =>
    isInCidr(value, parseIpv6(network), prefixLength, 128),
  )
}

function isRestrictedIpAddress(address) {
  const version = isIP(address)

  if (version === 4) return isRestrictedIpv4(address)
  if (version === 6) return isRestrictedIpv6(address)
  return true
}

function isReservedHostname(hostname) {
  return (
    hostname === 'localhost' ||
    RESERVED_HOST_SUFFIXES.some(
      (suffix) => hostname === suffix.slice(1) || hostname.endsWith(suffix),
    )
  )
}

function isValidDnsHostname(hostname) {
  if (hostname.length > 253 || !hostname.includes('.')) return false

  return hostname
    .split('.')
    .every(
      (label) =>
        label.length > 0 &&
        label.length <= 63 &&
        /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label),
    )
}

function hasControlCharacters(value) {
  return [...value].some((character) => {
    const code = character.charCodeAt(0)
    return code <= 0x1f || code === 0x7f
  })
}

export async function validateProductUrl(rawUrl, { lookup = dnsLookup } = {}) {
  if (
    typeof rawUrl !== 'string' ||
    rawUrl.length > MAX_URL_LENGTH ||
    hasControlCharacters(rawUrl)
  ) {
    throw new UnsafeUrlError()
  }

  let url

  try {
    url = new URL(rawUrl.trim())
  } catch {
    throw new UnsafeUrlError()
  }

  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.port
  ) {
    throw new UnsafeUrlError()
  }

  const hostname = url.hostname
    .replace(/^\[|\]$/g, '')
    .toLowerCase()
    .replace(/\.$/, '')

  if (!hostname || isReservedHostname(hostname)) throw new UnsafeUrlError()

  if (isIP(hostname)) {
    if (isRestrictedIpAddress(hostname)) throw new UnsafeUrlError()
  } else {
    if (!isValidDnsHostname(hostname)) throw new UnsafeUrlError()

    let addresses

    try {
      addresses = await lookup(hostname, { all: true, verbatim: true })
    } catch {
      throw new UnsafeUrlError()
    }

    if (
      !Array.isArray(addresses) ||
      addresses.length === 0 ||
      addresses.some(
        (record) =>
          !record ||
          typeof record.address !== 'string' ||
          isRestrictedIpAddress(record.address),
      )
    ) {
      throw new UnsafeUrlError()
    }
  }

  url.hash = ''
  return url.href
}
