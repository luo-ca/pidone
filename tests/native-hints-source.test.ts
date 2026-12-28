import { readdirSync, readFileSync } from "node:fs";
import { resolve, relative } from "node:path";
import ts from "typescript";
import { describe, expect, test } from "vitest";

const root = process.cwd();
const web = "src/web/";
const components = `${web}components/`;
const pathOf = (file: ts.SourceFile) => relative(root, file.fileName).replaceAll("\\", "/");

// These props name visible headings or an embedded document. Unknown component
// usages are reviewed too: a new wrapper can forward title through ...props.
const businessComponents: [string, string[]][] = [
  ["ui.tsx", ["ConfirmDialog", "DialogHeader", "Sheet"]],
  ["task-monitor.tsx", ["MissingState"]],
  ["change-reader.tsx", ["Failure"]],
  ["mcp-settings.tsx", ["McpDialog"]],
  ["prototype-attachment.tsx", ["ChatPrototype", "PrototypeCanvas"]],
  ["preview-frame.tsx", ["PreviewFrame"]],
  ["visual-preview.tsx", ["CanvasWindow"]],
];
const businessProps = new Map(businessComponents.map(([file, names]) => [components + file, names]));

// Separate HTML design examples, not loaded into PiDone's application DOM.
const prototypeSamples = new Set(["chat-shortcuts", "main-canvas", "user-question"].map(name => `${components}${name}.prototype.html`));

function name(node: ts.Node | undefined): string | undefined {
  if (!node) return;
  if (ts.isIdentifier(node) || ts.isStringLiteralLike(node)) return node.text;
  if (ts.isComputedPropertyName(node)) return literal(node.expression);
}

function literal(node: ts.Node | undefined): string | undefined {
  if (node && ts.isStringLiteralLike(node)) return node.text;
}

function member(node: ts.Node): { receiver: ts.Expression; key: string | undefined } | undefined {
  if (ts.isPropertyAccessExpression(node)) return { receiver: node.expression, key: node.name.text };
  if (ts.isElementAccessExpression(node)) return { receiver: node.expression, key: literal(node.argumentExpression) };
}

function inspect(source: ts.SourceFile, checker: ts.TypeChecker) {
  const issues: string[] = [];
  const file = pathOf(source);
  function issue(node: ts.Node, detail: string) {
    const { line, character } = source.getLineAndCharacterOfPosition(node.getStart(source));
    issues.push(`${file}:${line + 1}:${character + 1}: ${detail}`);
  }
  function declaration(node: ts.Node) {
    const symbol = checker.getSymbolAtLocation(node);
    return (symbol && (symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol).declarations?.[0]);
  }
  function isBusinessProp(tag: ts.Node) {
    const definition = declaration(tag);
    return !!definition && (ts.isFunctionDeclaration(definition) || ts.isVariableDeclaration(definition)) &&
      businessProps.get(pathOf(definition.getSourceFile()))?.includes(name(definition.name) ?? "");
  }
  function domType(receiver: ts.Expression) {
    const type = checker.getNonNullableType(checker.getTypeAtLocation(receiver));
    return checker.getPropertyOfType(type, "setAttribute")?.declarations?.some(d => d.getSourceFile().fileName.endsWith("/lib.dom.d.ts")) ||
      // Inline/product JS and explicit any assertions lack useful type information.
      (type.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0;
  }
  function docTitle(receiver: ts.Expression) {
    const definition = declaration(receiver);
    return receiver.getText() === "document" && definition?.getSourceFile().fileName.endsWith("/lib.dom.d.ts");
  }
  function previewName(node: ts.JsxOpeningLikeElement) {
    return file === `${components}preview-frame.tsx` && node.tagName.getText() === "iframe" &&
      node.attributes.properties.some(prop => ts.isJsxAttribute(prop) && prop.name.getText() === "sandbox" && literal(prop.initializer) === "allow-scripts") &&
      node.attributes.properties.some(prop => ts.isJsxAttribute(prop) && prop.name.getText() === "title" && prop.initializer &&
        ts.isJsxExpression(prop.initializer) && prop.initializer.expression?.getText() === "title") &&
      ancestorFunction(node) === "PreviewFrame";
  }
  function ancestorFunction(node: ts.Node) {
    for (let parent = node.parent; parent; parent = parent.parent) {
      if (ts.isFunctionDeclaration(parent) || ts.isFunctionExpression(parent)) return parent.name?.text;
    }
  }
  function objectTitle(input: ts.Expression | undefined, seen = new Set<ts.Node>()): boolean {
    if (!input || seen.has(input)) return false;
    seen.add(input);
    if (ts.isIdentifier(input)) {
      const decl = declaration(input);
      if (decl && ts.isVariableDeclaration(decl) && decl.getSourceFile() === source) return objectTitle(decl.initializer, seen);
      return false;
    }
    if (ts.isParenthesizedExpression(input) || ts.isAsExpression(input) || ts.isSatisfiesExpression(input) || ts.isNonNullExpression(input)) return objectTitle(input.expression, seen);
    if (ts.isConditionalExpression(input)) return objectTitle(input.whenTrue, seen) || objectTitle(input.whenFalse, seen);
    if (ts.isBinaryExpression(input)) return objectTitle(input.left, seen) || objectTitle(input.right, seen);
    return ts.isObjectLiteralExpression(input) && input.properties.some(prop =>
      ts.isSpreadAssignment(prop) ? objectTitle(prop.expression, seen) : name(prop.name)?.toLowerCase() === "title");
  }
  function markdownMapping(node: ts.JsxOpeningLikeElement) {
    const usage = declaration(node.tagName);
    const imported = ts.isIdentifier(node.tagName) && checker.getSymbolAtLocation(node.tagName)?.declarations?.some(d =>
      ts.isImportClause(d) && ts.isImportDeclaration(d.parent) && literal(d.parent.moduleSpecifier) === "react-markdown");
    if (!imported && !(usage && /\/react-markdown\//.test(usage.getSourceFile().fileName))) return;
    const prop = node.attributes.properties.find(a => ts.isJsxAttribute(a) && a.name.getText() === "components");
    const expression = prop && ts.isJsxAttribute(prop) && prop.initializer && ts.isJsxExpression(prop.initializer) ? prop.initializer.expression : undefined;
    const mapping = expression && declaration(expression);
    if (mapping && pathOf(mapping.getSourceFile()) === `${components}chat-markdown.tsx` &&
        ts.isVariableDeclaration(mapping) && name(mapping.name) === "markdownHintComponents") return;
    // Approved boundaries: real link/image behavior (Chat) and restricted evidence.
    // These call sites require browser assertions about title stripping, not just AST.
    const scope = ancestorFunction(node);
    if (expression && file === `${components}chat-markdown.tsx` && ["ChatMarkdown", "ScopeMarkdown", "ProposalMarkdown"].includes(scope ?? "")) return;
    if (expression && file === `${components}delivery-review.tsx` && scope === "MaterialDocument") return;
    issue(node, "ReactMarkdown needs reviewed link/image title handling and rendered-DOM coverage");
  }
  function visit(node: ts.Node) {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText();
      if (tag.toLowerCase() === "title") issue(node, "JSX <title> must not create an inline hover title");
      if (!isBusinessProp(node.tagName)) {
        for (const prop of node.attributes.properties) {
          if (ts.isJsxAttribute(prop) && prop.name.getText().toLowerCase() === "title" && !previewName(node)) {
            issue(prop, `title prop on <${tag}>; use data-action-hint for hover`);
          } else if (ts.isJsxSpreadAttribute(prop) && objectTitle(prop.expression)) {
            issue(prop, `title in props spread on <${tag}>`);
          }
        }
      }
      markdownMapping(node);
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && node.operatorToken.kind <= ts.SyntaxKind.LastAssignment) {
      const access = member(node.left);
      if (access?.key === "title" && !docTitle(access.receiver) && domType(access.receiver)) issue(node.left, "DOM .title assignment");
      const markup = literal(node.right);
      if (markup && access && ["innerHTML", "outerHTML"].includes(access.key ?? "") && domType(access.receiver) && staticMarkup(file, markup).length) {
        issue(node, `native hover title in ${access.key}`);
      }
    }
    if (ts.isCallExpression(node)) {
      const access = member(node.expression);
      const key = access?.key;
      const receiver = access?.receiver.getText();
      if (access && (key === "setAttribute" || key === "setAttributeNS" || key === "toggleAttribute") &&
          literal(node.arguments[key === "setAttributeNS" ? 1 : 0])?.toLowerCase() === "title") {
        issue(node, `explicit ${key} title write`);
      }
      if (access && (key === "createElement" || key === "createElementNS") &&
          literal(node.arguments[key === "createElementNS" ? 1 : 0])?.toLowerCase() === "title") {
        issue(node, `programmatic <title> via ${key}`);
      }
      if (key === "assign" && receiver === "Object" && node.arguments[0] && domType(node.arguments[0]) &&
          !docTitle(node.arguments[0]) && node.arguments.slice(1).some(prop => objectTitle(prop))) {
        issue(node, "DOM Object.assign with title");
      }
      const callee = declaration(node.expression);
      if ((key === "createElement" && receiver === "React") ||
          (callee && name((callee as ts.NamedDeclaration).name) === "createElement" && /\/@types\/react\//.test(callee.getSourceFile().fileName))) {
        if (literal(node.arguments[0])?.toLowerCase() === "title") issue(node, "React.createElement('title')");
        if (objectTitle(node.arguments[1])) issue(node, "title in React.createElement props");
      }
      const inlineHTML = key === "insertAdjacentHTML" ? literal(node.arguments[1]) : undefined;
      if (inlineHTML && staticMarkup(file, inlineHTML).length) issue(node, "native hover title in insertAdjacentHTML");
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return issues;
}

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const filename = `${dir}${entry.name}`;
    return entry.isDirectory() ? files(`${filename}/`) : [filename];
  });
}

function staticMarkup(file: string, text: string) {
  // The product HTML shell may name its tab. Inline SVG is not the document head.
  const html = text.replace(/<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "");
  let inHead = false;
  let svgDepth = 0;
  let tabTitleSeen = false;
  return Array.from(html.matchAll(/<(\/?)([a-z][\w:-]*)\b((?:"[^"]*"|'[^']*'|[^'"<>])*)>/gi)).flatMap(match => {
    const [, closing, tag, attrs] = match;
    const element = tag!.toLowerCase();
    if (element === "svg") svgDepth += closing ? -1 : attrs!.endsWith("/") ? 0 : 1;
    if (element === "head") inHead = !closing;
    if (closing) return [];
    if (element === "title" && file === "index.html" && inHead && !svgDepth && !tabTitleSeen) {
      tabTitleSeen = true;
      if (!attrs!.trim()) return [];
    }
    // Consume quoted values as units so a data attribute containing ` title=` doesn't count.
    const attrNames = Array.from(attrs!.matchAll(/([^\s=/'"<>]+)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?/g), attr => attr[1]!.toLowerCase());
    if (element === "title" || attrNames.includes("title")) return [`${file}: ${match[0]} can create a native hover title`];
    return [];
  });
}

const options: ts.CompilerOptions = { target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
  jsx: ts.JsxEmit.ReactJSX, allowJs: true, noEmit: true, skipLibCheck: true };
function scan(sources: string[], virtual = new Map<string, string>()) {
  const host = ts.createCompilerHost(options);
  const read = host.readFile.bind(host);
  host.readFile = file => virtual.get(resolve(file)) ?? read(file);
  const exists = host.fileExists.bind(host);
  host.fileExists = file => virtual.has(resolve(file)) || exists(file);
  const program = ts.createProgram(sources, options, host);
  const checker = program.getTypeChecker();
  return sources.flatMap(file => inspect(program.getSourceFile(file)!, checker));
}

function example(source: string, file = "src/web/example.tsx") {
  const path = resolve(file);
  return scan([path], new Map([[path, source]]));
}

describe("native hint source guard", () => {
  test("identifies DOM, JSX wrappers, title objects, explicit writes, SVG and unreviewed Markdown", () => {
    const diagnostics = example(`
      import * as Radix from "@radix-ui/react-dialog";
      import Markdown from "react-markdown";
      import React, { createElement as h } from "react";
      const node = document.createElement("span");
      const props = { ["title"]: "text" };
      const other = { ...props };
      <button title="label" />;
      <Control {...other} />;
      <Select title="label" />;
      <Radix.Title title="heading" />;
      <svg><title>Icon</title></svg>;
      <iframe title="unreviewed" />;
      <Markdown>{text}</Markdown>;
      node.title = "text";
      node["title"] += "more";
      node.setAttribute("TITLE", "text");
      node.setAttributeNS(null, "title", "text");
      document.createElementNS("http://www.w3.org/2000/svg", "title");
      Object.assign(node, props);
      React.createElement("input", other);
      h("title", null, "Icon");
      node.innerHTML = '<svg><title>Icon</title></svg>';
      node.insertAdjacentHTML("afterend", '<span title="text" />');
    `);
    expect(diagnostics.map(line => line.split(": ")[1])).toEqual([
      "title prop on <button>; use data-action-hint for hover",
      "title in props spread on <Control>",
      "title prop on <Select>; use data-action-hint for hover",
      "title prop on <Radix.Title>; use data-action-hint for hover",
      "JSX <title> must not create an inline hover title",
      "title prop on <iframe>; use data-action-hint for hover",
      "ReactMarkdown needs reviewed link/image title handling and rendered-DOM coverage",
      "DOM .title assignment", "DOM .title assignment", "explicit setAttribute title write", "explicit setAttributeNS title write",
      "programmatic <title> via createElementNS", "DOM Object.assign with title", "title in React.createElement props",
      "React.createElement('title')", "native hover title in innerHTML", "native hover title in insertAdjacentHTML",
    ]);
    expect(diagnostics[0]).toMatch(/^src\/web\/example\.tsx:\d+:\d+:/);
  });

  test("allows business data, reviewed heading props, the specific frame name and browser tab name", () => {
    expect(example(`
      import { DialogHeader as Heading } from "./components/ui";
      const item = { title: "Task" };
      item.title = "New title";
      <Heading title={<h2>{item.title}</h2>} />;
      <span data-action-hint={item.title} />;
      document.title = item.title;
    `)).toEqual([]);
    expect(example(`
      export function PreviewFrame({ title }: { title: string }) {
        return <iframe sandbox="allow-scripts" title={title} />;
      }
    `, `${components}preview-frame.tsx`)).toEqual([]);
    expect(staticMarkup("index.html", `<html><head><title>PiDone</title></head><body><p data-note='words title="quoted"'></p></body></html>`)).toEqual([]);
    expect(staticMarkup("index.html", `<head><title>PiDone</title><title>Extra</title></head><svg><title>Icon</title></svg><p title="note" />`)).toHaveLength(3);
  });

  test("product sources have no native hover-title writes", () => {
    const sources = files(web).filter(file => !prototypeSamples.has(file));
    const htmlSources = ["index.html", ...sources.filter(file => /\.(html|svg)$/.test(file))];
    const virtual = new Map<string, string>();
    const markupIssues = htmlSources.flatMap(file => {
      const text = readFileSync(file, "utf8");
      const scripts = Array.from(text.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi), match => match[1]).join("\n");
      if (scripts.trim()) virtual.set(resolve(`${file}.inline.js`), scripts);
      return staticMarkup(file, text);
    });
    // Not a whole-program taint analysis: opaque prop spreads, computed keys,
    // third-party rendering and runtime content still require rendered checks.
    expect([...markupIssues, ...scan([...sources.filter(file => /\.[jt]sx?$/.test(file)), ...virtual.keys()], virtual)]).toEqual([]);
  });
});
