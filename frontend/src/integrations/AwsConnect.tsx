import { useCallback, useEffect, useState } from 'react'
import { api } from '../api'
import { Button, Field } from '../components/ui'

type AwsConnection = { id: string; accountId: string; roleArn: string; region: string; status: string }

export default function AwsConnect() {
  const [connection, setConnection] = useState<AwsConnection | null>(null)
  const [amplifyGithub, setAmplifyGithub] = useState(false)
  const [githubToken, setGithubToken] = useState('')
  const [accessKeyId, setAccessKeyId] = useState('')
  const [secretAccessKey, setSecretAccessKey] = useState('')
  const [sessionToken, setSessionToken] = useState('')
  const [region, setRegion] = useState('us-east-1')
  const [roleArn, setRoleArn] = useState('')
  const [externalId, setExternalId] = useState('')
  const [challenge, setChallenge] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try { setConnection((await api.awsConnection() as { connection: AwsConnection }).connection) }
    catch { setConnection(null) }
    try { const result = await api.connections() as { connections: { providerType: string; status: string }[] }; setAmplifyGithub(result.connections.some(c => c.providerType === 'aws_amplify_github' && c.status === 'active')) } catch { setAmplifyGithub(false) }
  }, [])
  useEffect(() => { void load() }, [load])

  async function setup() {
    setBusy(true); setError('')
    try {
      const result = await api.setupAwsConnection({ accessKeyId, secretAccessKey, region, ...(sessionToken ? { sessionToken } : {}) }) as { externalId: string; challenge: string; callerArn: string }
      setExternalId(result.externalId); setChallenge(result.challenge)
      setError(`Caller: ${result.callerArn}. Create a role trust policy for this principal and require the external ID shown below.`)
    } catch (e: any) { setError(e?.body?.error?.message ?? 'Could not verify AWS credentials.') }
    finally { setBusy(false) }
  }
  async function connect() {
    setBusy(true); setError('')
    try {
      await api.connectAws({ accessKeyId, secretAccessKey, region, ...(sessionToken ? { sessionToken } : {}), challenge, roleArn })
      setAccessKeyId(''); setSecretAccessKey(''); setSessionToken(''); setExternalId(''); setChallenge(''); setRoleArn(''); await load()
    } catch (e: any) { setError(e?.body?.error?.message ?? 'Could not connect AWS role.') }
    finally { setBusy(false) }
  }
  async function disconnect() { setBusy(true); setError(''); try { await api.disconnectAws(); await load() } catch (e: any) { setError(e?.body?.error?.message ?? 'Could not disconnect AWS.') } finally { setBusy(false) } }
  async function connectGithub() { setBusy(true); setError(''); try { await api.connectAmplifyGithub(githubToken); setGithubToken(''); await load() } catch (e: any) { setError(e?.body?.error?.message ?? 'Could not authorize GitHub for Amplify.') } finally { setBusy(false) } }
  async function disconnectGithub() { setBusy(true); try { await api.disconnectAmplifyGithub(); await load() } finally { setBusy(false) } }

  return <div className="rounded-xl border border-line bg-sunken p-4 space-y-3">
    <div><h3 className="text-[13.5px] font-semibold text-ink">Amazon Web Services</h3>
      {connection ? <p className="text-[11.5px] text-muted">Connected to {connection.accountId} · {connection.region}</p>
        : <p className="text-[11.5px] text-faint">Connect a deployment role in your AWS account.</p>}</div>
    {connection ? <div className="space-y-3"><Button variant="ghost" size="sm" disabled={busy} onClick={() => void disconnect()}>Disconnect AWS</Button>
      <div className="border-t border-line pt-3"><p className="mb-2 text-xs text-muted">Amplify requires a separate GitHub token with repository contents read and webhook administration for the selected repository. SHIPYARD encrypts and stores one token for your account.</p>
        {amplifyGithub ? <Button variant="ghost" size="sm" disabled={busy} onClick={() => void disconnectGithub()}>Disconnect Amplify GitHub</Button> : <div className="space-y-2"><Field label="GitHub token for Amplify"><input className="w-full" type="password" autoComplete="new-password" value={githubToken} onChange={e => setGithubToken(e.target.value)} /></Field><Button size="sm" disabled={busy || !githubToken} onClick={() => void connectGithub()}>Authorize GitHub for Amplify</Button></div>}</div>
    </div> : <>
      <Field label="Access Key ID"><input className="w-full" autoComplete="off" value={accessKeyId} onChange={e => setAccessKeyId(e.target.value)} /></Field>
      <Field label="Secret Access Key"><input className="w-full" type="password" autoComplete="new-password" value={secretAccessKey} onChange={e => setSecretAccessKey(e.target.value)} /></Field>
      <Field label="Session token (if temporary)" optional><input className="w-full" type="password" autoComplete="new-password" value={sessionToken} onChange={e => setSessionToken(e.target.value)} /></Field>
      <Field label="AWS region"><input className="w-full" value={region} onChange={e => setRegion(e.target.value)} /></Field>
      <Button size="sm" disabled={busy || !accessKeyId || !secretAccessKey || !region} onClick={() => void setup()}>Verify credentials and generate external ID</Button>
      {externalId && <div className="space-y-2"><Field label="SHIPYARD external ID"><input className="w-full font-mono" readOnly value={externalId} /></Field>
        <p className="text-xs text-muted">Set the caller principal as the role trust principal, require this external ID, and grant that principal sts:AssumeRole on the role. GetCallerIdentity needs no IAM permission.</p>
        <Field label="Deployment role ARN"><input className="w-full" value={roleArn} onChange={e => setRoleArn(e.target.value)} /></Field>
        <Button size="sm" disabled={busy || !roleArn} onClick={() => void connect()}>Verify role and connect</Button></div>}
    </>}
    {error && <p className="text-xs text-muted break-words">{error}</p>}
  </div>
}
