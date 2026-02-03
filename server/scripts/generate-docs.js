const fs = require('fs');
const path = require('path');
const presetCore = require('mjml-preset-core');

const DOCS_VERSION = '4.18.0';
const OUTPUT_PATH = path.join(__dirname, '..', 'docs', 'mjml-core-4.18.0.json');
const NODE_MODULES = path.join(__dirname, '..', 'node_modules');

function stripHtml(input) {
  if (!input) return '';
  return input
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripMarkdown(input) {
  if (!input) return '';
  return stripHtml(input.replace(/`+/g, ''));
}

function parseSections(readme) {
  const sections = {};
  const parts = readme.split(/^###\s+/m).slice(1);
  for (const part of parts) {
    const lines = part.split('\n');
    const titleLine = lines.shift();
    const title = titleLine ? titleLine.trim() : '';
    const content = lines.join('\n');
    if (title) {
      sections[title] = content;
    }
  }
  return sections;
}

function firstParagraph(text) {
  const blocks = text.split(/\n\n+/).map(b => b.trim());
  for (const block of blocks) {
    if (!block) continue;
    if (block.startsWith('```')) continue;
    if (block.startsWith('<')) continue;
    if (block.startsWith('####')) continue;
    return stripMarkdown(block);
  }
  return '';
}

function parseAttributesTable(sectionText) {
  const idx = sectionText.indexOf('#### Attributes');
  if (idx === -1) return [];
  const tableLines = sectionText
    .slice(idx)
    .split('\n')
    .filter(line => line.trim().startsWith('|'));

  if (tableLines.length < 2) return [];
  const rows = [];
  for (const line of tableLines.slice(2)) {
    const cols = line
      .split('|')
      .slice(1, -1)
      .map(c => stripMarkdown(c.trim()));
    if (cols.length < 2) continue;
    rows.push({
      attribute: cols[0] || '',
      accepts: cols[1] || '',
      description: cols[2] || '',
      defaultValue: cols[3] || '',
    });
  }
  return rows;
}

function loadReadmes() {
  const readmes = new Map();
  const entries = fs.readdirSync(NODE_MODULES, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (!entry.name.startsWith('mjml-')) continue;
    const readmePath = path.join(NODE_MODULES, entry.name, 'README.md');
    if (!fs.existsSync(readmePath)) continue;
    readmes.set(entry.name, fs.readFileSync(readmePath, 'utf8'));
  }
  return readmes;
}

function buildDocs() {
  const readmes = loadReadmes();
  const tags = {};

  for (const component of presetCore.components) {
    const componentName = component.componentName;
    if (!componentName) continue;

    let sectionText = '';
    for (const readme of readmes.values()) {
      const sections = parseSections(readme);
      if (sections[componentName]) {
        sectionText = sections[componentName];
        break;
      }
    }

    const description = sectionText ? firstParagraph(sectionText) : '';
    const attrRows = sectionText ? parseAttributesTable(sectionText) : [];
    const allowed = component.allowedAttributes || {};
    const defaults = component.defaultAttributes || {};

    const attributes = {};

    for (const [name, accepts] of Object.entries(allowed)) {
      attributes[name] = {
        accepts: stripMarkdown(accepts),
        description: '',
        default: defaults[name] || '',
      };
    }

    for (const row of attrRows) {
      if (!row.attribute) continue;
      if (!attributes[row.attribute]) {
        attributes[row.attribute] = {
          accepts: '',
          description: '',
          default: '',
        };
      }
      if (row.accepts) attributes[row.attribute].accepts = row.accepts;
      if (row.description) attributes[row.attribute].description = row.description;
      if (row.defaultValue) attributes[row.attribute].default = row.defaultValue;
    }

    tags[componentName] = {
      description,
      attributes,
    };
  }

  if (!tags.mjml) {
    tags.mjml = {
      description: 'Root tag for an MJML document.',
      attributes: {},
    };
  }

  return {
    version: DOCS_VERSION,
    source: 'MJML package readmes and component definitions',
    tags,
  };
}

const docs = buildDocs();
fs.writeFileSync(OUTPUT_PATH, JSON.stringify(docs, null, 2) + '\n', 'utf8');
console.log(`Generated ${OUTPUT_PATH}`);
