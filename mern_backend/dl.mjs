import dotenv from 'dotenv'; dotenv.config()
const { loadGithubToken } = await import('./src/modules/auth/tokens.js')
const t = await loadGithubToken('usr_70fa59bab68f4d1f89dc33b2bf390970')
const H = { Authorization: `Bearer ${t}`, Accept: 'application/vnd.github+json', 'User-Agent': 'shipyard' }
const r = await fetch('https://api.github.com/repos/divy13ansh/BALD/tarball/05c239f', { headers: H, redirect: 'follow' })
console.log('tarball status:', r.status)
if (!r.ok) { console.log((await r.text()).slice(0, 200)); process.exit(1) }
const buf = Buffer.from(await r.arrayBuffer())
const { writeFileSync } = await import('node:fs')
writeFileSync('/tmp/bald/src.tgz', buf)
console.log('bytes:', buf.length)
