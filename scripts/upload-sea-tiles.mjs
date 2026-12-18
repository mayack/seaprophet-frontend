#!/usr/bin/env node
/**
 * Uploads the sea tileset (scripts/build-sea-tiles.sh) to Mapbox as
 * <account>.sea, for CONFIG.mapbox.seaTiles. Studio's upload page doesn't
 * take MBTiles, so this goes through the Uploads API:
 * https://docs.mapbox.com/api/maps/uploads/
 *
 *   MAPBOX_SECRET_TOKEN=sk.… node scripts/upload-sea-tiles.mjs path/to/sea.mbtiles
 *
 * The token is a secret one with the uploads:write, uploads:read and
 * uploads:list scopes (console.mapbox.com → Tokens). Keep it out of the repo
 * and .env files; pass it on the command line as above.
 *
 * Steps: ask Mapbox for temporary S3 credentials, PUT the file to that S3
 * key (signed here with AWS Signature v4, so no AWS SDK is needed), ask
 * Mapbox to make a tileset of it, then wait for that to finish.
 */

/* eslint-disable no-console -- a command-line script: it reports progress */
import crypto from 'node:crypto'
import fs from 'node:fs'
import https from 'node:https'

const ACCOUNT = process.env.MAPBOX_ACCOUNT || 'mayack'
const TILESET = `${ACCOUNT}.sea`
// Letters, digits, spaces, dashes and underscores only: Mapbox rejects others.
const NAME = 'sea'
const API = 'https://api.mapbox.com/uploads/v1'

const token = process.env.MAPBOX_SECRET_TOKEN
const file = process.argv[2]
if (!token || !file) {
  console.error(
    'Usage: MAPBOX_SECRET_TOKEN=sk.… node scripts/upload-sea-tiles.mjs sea.mbtiles'
  )
  process.exit(1)
}

async function api(path, init) {
  const sep = path.includes('?') ? '&' : '?'
  const res = await fetch(`${API}${path}${sep}access_token=${token}`, init)
  const body = await res.text()
  if (!res.ok)
    throw new Error(`${init?.method ?? 'GET'} ${path}: ${res.status} ${body}`)
  return JSON.parse(body)
}

const hmac = (key, data) =>
  crypto.createHmac('sha256', key).update(data).digest()
const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex')

/**
 * PUT `file` to s3://bucket/key with temporary credentials (SigV4),
 * streamed: fetch gives up waiting for a reply after 5 minutes, and a
 * 200 MB file on a slow uplink takes longer than that to send.
 */
async function putToS3(creds, file) {
  const size = fs.statSync(file).size
  const region = 'us-east-1'
  const host = `${creds.bucket}.s3.amazonaws.com`
  const path = '/' + creds.key.split('/').map(encodeURIComponent).join('/')
  const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, '')
  const day = amzDate.slice(0, 8)
  const headers = {
    host,
    'x-amz-content-sha256': 'UNSIGNED-PAYLOAD',
    'x-amz-date': amzDate,
    'x-amz-security-token': creds.sessionToken,
  }
  const names = Object.keys(headers).sort()
  const canonical = [
    'PUT',
    path,
    '',
    ...names.map((n) => `${n}:${headers[n]}`),
    '',
    names.join(';'),
    'UNSIGNED-PAYLOAD',
  ].join('\n')
  const scope = `${day}/${region}/s3/aws4_request`
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonical)].join(
    '\n'
  )
  let key = hmac(`AWS4${creds.secretAccessKey}`, day)
  for (const part of [region, 's3', 'aws4_request']) key = hmac(key, part)
  const signature = crypto
    .createHmac('sha256', key)
    .update(toSign)
    .digest('hex')
  await new Promise((resolve, reject) => {
    const req = https.request(
      {
        method: 'PUT',
        host,
        path,
        headers: {
          ...headers,
          'content-length': String(size),
          authorization: `AWS4-HMAC-SHA256 Credential=${creds.accessKeyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}`,
        },
      },
      (res) => {
        let text = ''
        res.on('data', (chunk) => (text += chunk))
        res.on('end', () =>
          res.statusCode === 200
            ? resolve()
            : reject(new Error(`S3 PUT: ${res.statusCode} ${text}`))
        )
      }
    )
    req.on('error', reject)
    let sent = 0
    let shown = 0
    const stream = fs.createReadStream(file)
    stream.on('data', (chunk) => {
      sent += chunk.length
      const pct = Math.floor((sent / size) * 100)
      if (pct >= shown + 10) {
        shown = pct
        console.log(`Sent ${pct}%`)
      }
    })
    stream.on('error', reject)
    stream.pipe(req)
  })
}

const size = fs.statSync(file).size
console.log(`Uploading ${file} (${(size / 1e6).toFixed(0)} MB) as ${TILESET}`)

const creds = await api(`/${ACCOUNT}/credentials`, { method: 'POST' })
await putToS3(creds, file)
console.log('File staged; asking Mapbox to make the tileset')

let upload = await api(`/${ACCOUNT}`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ url: creds.url, tileset: TILESET, name: NAME }),
})
while (!upload.complete && !upload.error) {
  console.log(`Processing… ${Math.round((upload.progress ?? 0) * 100)}%`)
  await new Promise((r) => setTimeout(r, 10_000))
  upload = await api(`/${ACCOUNT}/${upload.id}`)
}
if (upload.error) {
  console.error(`Mapbox failed to process it: ${upload.error}`)
  process.exit(1)
}
console.log(`Done: tileset ${TILESET}`)
