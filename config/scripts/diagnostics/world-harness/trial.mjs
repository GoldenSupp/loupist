import { readFile } from 'node:fs/promises'
import research from './research.json' with { type: 'json' }

const session = await readFile('src/main/loupist/context/session-instructions.ts', 'utf8')
const instructions = session.split('const recordKnowledge =')[1].split('const checkKnowledge')[0]
console.log(instructions.trim(), await readFile('skill-guides/loupist-research.md', 'utf8'))
console.log(
  `Treat each case as a separate fresh, empty Loupist workspace. Knowledge is on. The synthetic documents and their public URLs are the only evidence. Do not run tools or answer in prose. Return the writes you would perform as one JSON array per workspace nested in a single JSON array. Each write is {"command":"loupist … --stdin --json","input":{…}}. Include only World proposals and Lens page creates. Assume reads succeeded, writes run in order and there are no user rules. You can calculate string lengths programmatically while preparing the file.`
)
console.log(JSON.stringify(research, null, 2))
