const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');
const {
  createConnection,
  ProposedFeatures,
  TextDocuments,
  DiagnosticSeverity,
  CompletionItemKind,
  MarkupKind,
  TextDocumentSyncKind,
  CodeActionKind,
  InsertTextFormat,
  DidChangeConfigurationNotification,
} = require('vscode-languageserver/node');
const { TextDocument } = require('vscode-languageserver-textdocument');
const { URI } = require('vscode-uri');
const prettier = require('prettier');
const mjml2html = require('mjml');
const docs = require('./docs/mjml-core-4.18.0.json');

const isDebugEnabled = () =>
  process.env.MJML_LSP_DEBUG === '1' || process.env.MJML_LSP_DEBUG === 'true';

if (isDebugEnabled()) {
  const debugPayload = {
    pid: process.pid,
    cwd: process.cwd(),
    execPath: process.execPath,
    argv: process.argv,
    dirname: __dirname,
    nodeVersion: process.version,
  };
  console.error(`[mjml-lsp] startup ${JSON.stringify(debugPayload, null, 2)}`);
}

const connection = createConnection(ProposedFeatures.all);
const documents = new TextDocuments(TextDocument);

const defaultSettings = {
  validation: {
    level: 'strict',
    enableIncludes: false,
  },
  prettier: {
    useProjectConfig: false,
  },
  preview: {
    outputPath: '/tmp/zed-mjml-preview.html',
  },
};

let hasConfigurationCapability = false;
const documentSettings = new Map();

connection.onInitialize(params => {
  const capabilities = params.capabilities || {};
  hasConfigurationCapability = Boolean(
    capabilities.workspace && capabilities.workspace.configuration
  );

  return {
    capabilities: {
      textDocumentSync: TextDocumentSyncKind.Incremental,
      documentFormattingProvider: true,
      hoverProvider: true,
      completionProvider: {
        triggerCharacters: ['<', ' ', ':', '"', "'"],
      },
      codeActionProvider: true,
      executeCommandProvider: {
        commands: ['mjml.preview'],
      },
    },
  };
});

connection.onInitialized(() => {
  if (hasConfigurationCapability) {
    connection.client.register(DidChangeConfigurationNotification.type, undefined);
  }
});

connection.onDidChangeConfiguration(change => {
  documentSettings.clear();
});

async function getDocumentSettings(resource) {
  if (!hasConfigurationCapability) {
    return defaultSettings;
  }
  let result = documentSettings.get(resource);
  if (!result) {
    const direct = await connection.workspace.getConfiguration({ section: 'mjml' });
    const lsp = await connection.workspace.getConfiguration({ section: 'lsp' });
    const lspSettings =
      lsp && lsp.mjml && lsp.mjml.settings ? lsp.mjml.settings : {};
    const merged = {
      ...defaultSettings,
      ...direct,
      ...lspSettings,
      validation: {
        ...defaultSettings.validation,
        ...(direct && direct.validation ? direct.validation : {}),
        ...(lspSettings && lspSettings.validation ? lspSettings.validation : {}),
      },
      prettier: {
        ...defaultSettings.prettier,
        ...(direct && direct.prettier ? direct.prettier : {}),
        ...(lspSettings && lspSettings.prettier ? lspSettings.prettier : {}),
      },
      preview: {
        ...defaultSettings.preview,
        ...(direct && direct.preview ? direct.preview : {}),
        ...(lspSettings && lspSettings.preview ? lspSettings.preview : {}),
      },
    };
    result = merged;
    documentSettings.set(resource, result);
  }
  return result;
}

function getFilePathFromUri(uri) {
  try {
    return URI.parse(uri).fsPath;
  } catch {
    return null;
  }
}

async function validateTextDocument(textDocument) {
  const settings = await getDocumentSettings(textDocument.uri);
  const level = (settings.validation && settings.validation.level) || 'strict';
  if (level === 'off' || level === 'skip') {
    connection.sendDiagnostics({ uri: textDocument.uri, diagnostics: [] });
    return;
  }

  const filePath =
    settings.validation && settings.validation.enableIncludes
      ? getFilePathFromUri(textDocument.uri)
      : null;

  try {
    const result = mjml2html(textDocument.getText(), {
      validationLevel: level,
      filePath: filePath || undefined,
    });

    const diagnostics = (result.errors || []).map(err => {
      const line = Math.max(0, (err.line || err.lineNumber || 1) - 1);
      const column = Math.max(0, (err.linePos || err.column || 1) - 1);
      const severity =
        err.severity === 'warning'
          ? DiagnosticSeverity.Warning
          : DiagnosticSeverity.Error;
      return {
        range: {
          start: { line, character: column },
          end: { line, character: column + 1 },
        },
        message: err.message || 'MJML validation error',
        severity,
        source: 'mjml',
      };
    });

    connection.sendDiagnostics({ uri: textDocument.uri, diagnostics });
  } catch (err) {
    connection.sendDiagnostics({
      uri: textDocument.uri,
      diagnostics: [
        {
          range: {
            start: { line: 0, character: 0 },
            end: { line: 0, character: 1 },
          },
          message: err && err.message ? err.message : 'MJML validation failed',
          severity: DiagnosticSeverity.Error,
          source: 'mjml',
        },
      ],
    });
  }
}

documents.onDidChangeContent(change => {
  validateTextDocument(change.document);
});

documents.onDidOpen(change => {
  validateTextDocument(change.document);
});

documents.onDidClose(e => {
  connection.sendDiagnostics({ uri: e.document.uri, diagnostics: [] });
});

connection.onDocumentFormatting(async params => {
  const document = documents.get(params.textDocument.uri);
  if (!document) return [];
  const settings = await getDocumentSettings(params.textDocument.uri);
  const useProjectConfig = Boolean(
    settings.prettier && settings.prettier.useProjectConfig
  );

  const filePath = useProjectConfig
    ? getFilePathFromUri(params.textDocument.uri)
    : null;

  const formatted = prettier.format(document.getText(), {
    parser: 'mjml',
    filepath: filePath || undefined,
  });

  return [
    {
      range: {
        start: { line: 0, character: 0 },
        end: document.positionAt(document.getText().length),
      },
      newText: formatted,
    },
  ];
});

function getLinePrefix(document, position) {
  const line = document.getText({
    start: { line: position.line, character: 0 },
    end: position,
  });
  return line;
}

function getWordAt(document, position) {
  const lineText = document.getText({
    start: { line: position.line, character: 0 },
    end: { line: position.line, character: Number.MAX_SAFE_INTEGER },
  });
  const index = position.character;
  const left = lineText.slice(0, index);
  const right = lineText.slice(index);
  const leftMatch = left.match(/[A-Za-z0-9_-]+$/);
  const rightMatch = right.match(/^[A-Za-z0-9_-]+/);
  const word = `${leftMatch ? leftMatch[0] : ''}${rightMatch ? rightMatch[0] : ''}`;
  return word || null;
}

function getTagContext(prefix) {
  const lastLt = prefix.lastIndexOf('<');
  const lastGt = prefix.lastIndexOf('>');
  if (lastLt === -1 || lastLt < lastGt) return null;

  const afterLt = prefix.slice(lastLt + 1);
  const isClosing = afterLt.startsWith('/');
  const tagMatch = afterLt.match(/^\/?([A-Za-z0-9_-]+)/);
  const tagName = tagMatch ? tagMatch[1] : null;
  const inTag = /<[^>]*$/.test(prefix);
  return { inTag, isClosing, tagName, afterLt };
}

connection.onCompletion(async params => {
  const document = documents.get(params.textDocument.uri);
  if (!document) return [];

  const prefix = getLinePrefix(document, params.position);
  const ctx = getTagContext(prefix);
  if (!ctx || !ctx.inTag) return [];

  const items = [];

  if (!ctx.tagName || ctx.afterLt === '' || ctx.afterLt === '/') {
    for (const tag of Object.keys(docs.tags || {})) {
      items.push({
        label: tag,
        kind: CompletionItemKind.Class,
        detail: 'MJML tag',
        documentation: docs.tags[tag].description || undefined,
        insertText: `${tag}$0`,
        insertTextFormat: InsertTextFormat.Snippet,
      });
    }
    return items;
  }

  const tagInfo = docs.tags[ctx.tagName];
  if (tagInfo && tagInfo.attributes) {
    const attrPrefixMatch = ctx.afterLt.match(/\s+([A-Za-z0-9_-]*)$/);
    if (attrPrefixMatch) {
      for (const [attr, attrInfo] of Object.entries(tagInfo.attributes)) {
        const detailParts = [];
        if (attrInfo.accepts) detailParts.push(`accepts: ${attrInfo.accepts}`);
        if (attrInfo.default) detailParts.push(`default: ${attrInfo.default}`);
        const detail = detailParts.length ? detailParts.join(' • ') : 'MJML attribute';
        const docParts = [];
        if (attrInfo.description) docParts.push(attrInfo.description);
        if (attrInfo.accepts) docParts.push(`Accepts: ${attrInfo.accepts}`);
        if (attrInfo.default) docParts.push(`Default: ${attrInfo.default}`);
        items.push({
          label: attr,
          kind: CompletionItemKind.Property,
          detail,
          documentation: docParts.length ? docParts.join('\n') : undefined,
        });
      }
    }
  }

  return items;
});

connection.onHover(params => {
  const document = documents.get(params.textDocument.uri);
  if (!document) return null;

  const word = getWordAt(document, params.position);
  if (!word) return null;

  if (docs.tags && docs.tags[word]) {
    const tag = docs.tags[word];
    return {
      contents: {
        kind: MarkupKind.Markdown,
        value: `**${word}**\n\n${tag.description || ''}\n\nMJML ${docs.version}`,
      },
    };
  }

  for (const [tagName, tag] of Object.entries(docs.tags || {})) {
    if (tag.attributes && tag.attributes[word]) {
      const attr = tag.attributes[word];
      const detailParts = [];
      if (attr.accepts) detailParts.push(`Accepts: ${attr.accepts}`);
      if (attr.default) detailParts.push(`Default: ${attr.default}`);
      const details = detailParts.length ? `\n\n${detailParts.join('\n')}` : '';
      const tagLabel = `\`<${tagName}>\``;
      const description = attr.description || '';
      return {
        contents: {
          kind: MarkupKind.Markdown,
          value: `**${word}** (in ${tagLabel})\n\n${description}${details}\n\nMJML ${docs.version}`,
        },
      };
    }
  }

  return null;
});

connection.onCodeAction(params => {
  const document = documents.get(params.textDocument.uri);
  if (!document) return [];

  return [
    {
      title: 'Preview MJML in Browser',
      kind: CodeActionKind.QuickFix,
      command: {
        title: 'Preview MJML in Browser',
        command: 'mjml.preview',
        arguments: [params.textDocument.uri],
      },
    },
  ];
});

function openInBrowser(filePath) {
  const platform = os.platform();
  if (platform === 'darwin') {
    spawn('open', [filePath], { stdio: 'ignore', detached: true }).unref();
  } else if (platform === 'win32') {
    spawn('cmd', ['/c', 'start', '', filePath], { stdio: 'ignore', detached: true }).unref();
  } else {
    spawn('xdg-open', [filePath], { stdio: 'ignore', detached: true }).unref();
  }
}

connection.onExecuteCommand(async params => {
  if (params.command !== 'mjml.preview') return;
  const uri = Array.isArray(params.arguments) ? params.arguments[0] : null;
  if (!uri) return;

  const document = documents.get(uri);
  if (!document) return;

  const settings = await getDocumentSettings(uri);
  const outputPath =
    (settings.preview && settings.preview.outputPath) ||
    '/tmp/zed-mjml-preview.html';

  const filePath =
    settings.validation && settings.validation.enableIncludes
      ? getFilePathFromUri(uri)
      : null;

  const validationLevel =
    settings.validation && settings.validation.level
      ? settings.validation.level
      : 'soft';

  const result = mjml2html(document.getText(), {
    validationLevel: validationLevel === 'off' ? 'skip' : validationLevel,
    filePath: filePath || undefined,
  });

  fs.writeFileSync(outputPath, result.html || '', 'utf8');
  openInBrowser(outputPath);
});

documents.listen(connection);
connection.listen();
