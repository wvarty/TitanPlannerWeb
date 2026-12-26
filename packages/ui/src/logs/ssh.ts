import type { SshPlace } from '@tgcs/core/api/services-ssh-logs.ts'

/** TP's one line, "user:password@host:/dir/path/": its parts. The last @ ends the password, which may have one of its own. */
export function parseScp(text: string): Pick<SshPlace, 'user' | 'password' | 'host' | 'port' | 'folder'> | undefined {
  const m = /^([^:@\s]+)(?::(.*))?@([^:@/\s]+):(?:(\d+)(?=\/))?(\/.*)$/.exec(text.trim())
  return m ? { user: m[1]!, password: m[2] ?? '', host: m[3]!, port: m[4] ? Number(m[4]) : 22, folder: m[5]! } : undefined
}
