import type { Monaco } from '@monaco-editor/react'
import type { languages } from 'monaco-editor'
import { scriptConstants, scriptFunctions } from '../../../../shared/chart-script/language'

export const studyScriptId = 'loupist-study-script'
const functions = new Map(
  Object.entries(scriptFunctions).map(([name, help]) => {
    const [signature, documentation] = help.split(' — ')
    return [name, { signature, documentation }] as const
  })
)
const keywords = [
  'var',
  'if',
  'else',
  'for',
  'to',
  'by',
  'while',
  'and',
  'or',
  'not',
  'int',
  'float',
  'bool',
  'string',
  'color',
  'true',
  'false',
  'na'
]

const grammar: languages.IMonarchLanguage = {
  defaultToken: '',
  keywords,
  builtins: [...functions.keys()],
  constants: scriptConstants,
  tokenizer: {
    root: [
      [/\s+/, 'white'],
      [/\/\/.*/, 'comment'],
      [/"(?:[^"\\]|\\.)*"?/, 'string'],
      [/'(?:[^'\\]|\\.)*'?/, 'string'],
      [/#(?:[a-fA-F0-9]{8}|[a-fA-F0-9]{6})\b/, 'number.hex'],
      [/(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?/, 'number'],
      [
        /[a-zA-Z_]\w*(?:\.\w+)?/,
        {
          cases: {
            '@builtins': 'type.identifier',
            '@keywords': 'keyword',
            '@constants': 'constant',
            '@default': 'identifier'
          }
        }
      ],
      [/[()[\]]/, '@brackets'],
      [/[+\-*/%<>!=:?]+/, 'operator'],
      [/[,.]/, 'delimiter']
    ]
  }
}

export function registerStudyScript(monaco: Monaco) {
  const api = monaco.languages
  if (api.getLanguages().some(({ id }) => id === studyScriptId)) {
    return
  }
  api.register({ id: studyScriptId, aliases: ['Study Script'] })
  api.setLanguageConfiguration(studyScriptId, {
    comments: { lineComment: '//' },
    brackets: [
      ['(', ')'],
      ['[', ']']
    ],
    wordPattern: /[a-zA-Z_]\w*(?:\.\w*)?/g,
    autoClosingPairs: [
      { open: '(', close: ')' },
      { open: '[', close: ']' },
      { open: '"', close: '"', notIn: ['string', 'comment'] },
      { open: "'", close: "'", notIn: ['string', 'comment'] }
    ]
  })
  api.setMonarchTokensProvider(studyScriptId, grammar)
  const entries = [...new Set([...functions.keys(), ...scriptConstants, ...keywords])]
  api.registerCompletionItemProvider(studyScriptId, {
    triggerCharacters: ['.'],
    provideCompletionItems(model, position) {
      const { lineNumber, column } = position
      const line = model.getLineContent(lineNumber)
      const word = model.getWordAtPosition(position)
      const startColumn = word?.startColumn ?? column
      const endColumn = word?.endColumn ?? column
      const prefix = line.slice(startColumn - 1, column - 1)
      const namespace = prefix.slice(0, prefix.indexOf('.') + 1)
      const range = {
        startLineNumber: lineNumber,
        endLineNumber: lineNumber,
        startColumn,
        endColumn
      }
      const suggestions = entries
        .filter((name) => name.startsWith(namespace))
        .map((name) => {
          const fn = functions.get(name)
          const call = fn && line[endColumn - 1] !== '('
          return {
            label: name,
            detail: fn?.signature,
            documentation: fn?.documentation,
            kind: fn
              ? api.CompletionItemKind.Function
              : keywords.includes(name)
                ? api.CompletionItemKind.Keyword
                : api.CompletionItemKind.Constant,
            insertText: call ? `${name}($0)` : name,
            insertTextRules: call ? api.CompletionItemInsertTextRule.InsertAsSnippet : undefined,
            range
          }
        })
      return { suggestions }
    }
  })
  api.registerHoverProvider(studyScriptId, {
    provideHover(model, position) {
      const word = model.getWordAtPosition(position)
      const fn = word && functions.get(word.word)
      if (!word || !fn) {
        return null
      }
      const { lineNumber } = position
      return {
        range: {
          startLineNumber: lineNumber,
          endLineNumber: lineNumber,
          startColumn: word.startColumn,
          endColumn: word.endColumn
        },
        contents: [{ value: `\`${fn.signature}\`\n\n${fn.documentation}` }]
      }
    }
  })
}
