// Quill Delta → Markdown. Pure JS, no DOM. Supports the formats LawHow's toolbar exposes
// plus the custom `lawref` embed (rendered as §184) and the `diagram` block embed (a list).
'use strict';

const LawUtils = require('./law-utils');
const Diagram = require('./diagram');

function escapeInline(text) {
  return text.replace(/([*_`~\\])/g, '\\$1');
}

function renderSegment(seg) {
  if (seg.embed) {
    const e = seg.embed;
    if (e.lawref) return e.lawref.id && e.lawref.id.includes(':') ? LawUtils.refLabel(e.lawref.id, null) : e.lawref.label || '';
    if (e.image) return '![](' + e.image + ')';
    if (e.diagram) return ['**關係圖**', '', ...Diagram.toText(e.diagram).map((l) => '- ' + escapeInline(l))].join('\n');
    return '';
  }
  let t = escapeInline(seg.text);
  const a = seg.attrs || {};
  if (a.code) t = '`' + seg.text + '`';
  if (a.bold) t = '**' + t + '**';
  if (a.italic) t = '*' + t + '*';
  if (a.strike) t = '~~' + t + '~~';
  if (a.underline) t = '<u>' + t + '</u>';
  if (a.link) t = '[' + t + '](' + a.link + ')';
  return t;
}

// Split ops into lines: [{ segments:[{text,attrs}|{embed}], attrs:{block attrs} }]
function toLines(ops) {
  const lines = [];
  let cur = { segments: [], attrs: {} };
  for (const op of ops || []) {
    if (typeof op.insert === 'string') {
      const parts = op.insert.split('\n');
      parts.forEach((part, i) => {
        if (part) cur.segments.push({ text: part, attrs: op.attributes || {} });
        if (i < parts.length - 1) {
          cur.attrs = op.attributes || {};
          lines.push(cur);
          cur = { segments: [], attrs: {} };
        }
      });
    } else if (op.insert && typeof op.insert === 'object' && op.insert.diagram) {
      // block embed: always a line of its own
      if (cur.segments.length) lines.push(cur);
      lines.push({ segments: [{ embed: op.insert, attrs: {} }], attrs: {} });
      cur = { segments: [], attrs: {} };
    } else if (op.insert && typeof op.insert === 'object') {
      cur.segments.push({ embed: op.insert, attrs: op.attributes || {} });
    }
  }
  if (cur.segments.length) lines.push(cur);
  return lines;
}

function deltaToMarkdown(delta) {
  const ops = delta && delta.ops ? delta.ops : [];
  const lines = toLines(ops);
  const out = [];
  let inCode = false;
  let listCounters = [];
  let prevWasList = false;

  const flushCode = () => {
    if (inCode) {
      out.push('```');
      inCode = false;
    }
  };

  for (const line of lines) {
    const a = line.attrs;
    const inline = line.segments.map(renderSegment).join('');
    if (a['code-block']) {
      if (!inCode) {
        if (out.length && out[out.length - 1] !== '') out.push('');
        out.push('```');
        inCode = true;
      }
      out.push(line.segments.map((s) => (s.text != null ? s.text : '')).join(''));
      prevWasList = false;
      continue;
    }
    flushCode();
    if (a.list) {
      const indent = a.indent || 0;
      listCounters.length = indent + 1;
      let marker;
      if (a.list === 'ordered') {
        listCounters[indent] = (prevWasList ? listCounters[indent] || 0 : 0) + 1;
        marker = listCounters[indent] + '.';
      } else if (a.list === 'checked') marker = '- [x]';
      else if (a.list === 'unchecked') marker = '- [ ]';
      else marker = '-';
      out.push('    '.repeat(indent) + marker + ' ' + inline);
      prevWasList = true;
      continue;
    }
    if (prevWasList) {
      out.push('');
      listCounters = [];
      prevWasList = false;
    }
    if (a.header) {
      out.push('#'.repeat(a.header) + ' ' + inline, '');
    } else if (a.blockquote) {
      out.push('> ' + inline);
    } else if (inline === '') {
      if (out.length && out[out.length - 1] !== '') out.push('');
    } else {
      out.push(inline, '');
    }
  }
  flushCode();
  while (out.length && out[out.length - 1] === '') out.pop();
  return out.join('\n') + '\n';
}

module.exports = { deltaToMarkdown, toLines };
