import { test } from "node:test";
import assert from "node:assert/strict";
import { buildMirror, isDiagramBlock, parseOptions, withMirror } from "../src/blockString.ts";
import { hasDiagramProps, mergeDiagramProps, readDiagram } from "../src/schema.ts";
import {
  expandDiagrams,
  extractLabels,
  extractLinks,
  inflateDiagram,
  isEmptyDiagram,
  isMxFile,
  labelText,
  pageNames,
  wrapAsMxFile,
  xmlFromPng,
  xmlFromSvg,
} from "../src/diagram.ts";
import { dataUriToText, decodeDataUri, parseEditorEvent } from "../src/protocol.ts";
import { findRoamLinks, mirrorRefs, plainRoamText, refLink, roamLinkFromHref } from "../src/links.ts";
import { escapeRegExp, rankPages } from "../src/search.ts";

const MODEL =
  '<mxGraphModel dx="1" dy="1" grid="1"><root><mxCell id="0"/><mxCell id="1" parent="0"/>' +
  '<mxCell id="2" value="Start" style="ellipse;" vertex="1" parent="1"><mxGeometry x="1" y="1" width="1" height="1" as="geometry"/></mxCell>' +
  '<mxCell id="3" value="&lt;div&gt;Line&amp;nbsp;one&lt;br&gt;Line two&lt;/div&gt;" style="text;html=1;" vertex="1" parent="1"/>' +
  '<UserObject label="[[Project X]] &amp; #todo" link="data:page/id,abc" id="4"><mxCell style="rounded=1;" vertex="1" parent="1"/></UserObject>' +
  '<mxCell id="5" style="edgeStyle=orthogonalEdgeStyle;" edge="1" parent="1" source="2" target="3"/>' +
  "</root></mxGraphModel>";
const FILE = `<mxfile host="embed.diagrams.net" pages="2"><diagram id="a" name="Overview">${MODEL}</diagram><diagram id="b">${MODEL}</diagram></mxfile>`;

test("detects diagram blocks and parses overrides", () => {
  assert.equal(isDiagramBlock("{{drawio}}"), true);
  assert.equal(isDiagramBlock("caption {{drawio: height=400}} tail"), true);
  assert.equal(isDiagramBlock("{{[[drawio]]}}"), false);
  assert.equal(isDiagramBlock("{{drawio-thing}}"), false);
  assert.deepEqual(parseOptions("{{drawio}}"), {});
  assert.deepEqual(parseOptions("{{drawio: height=400}}"), { height: 400 });
  assert.deepEqual(parseOptions("{{drawio: width=300, height=200}}"), { width: 300, height: 200 });
  assert.deepEqual(parseOptions("{{drawio:height=abc width=-5 depth=3}}"), {});
});

test("buildMirror joins labels in Roam's native format", () => {
  assert.equal(buildMirror(["Start", "  ", "a\nb", "x }} y"]), "{{-: Text elements in drawing: Start ; a b ; x } } y }}");
  assert.equal(buildMirror([]), "");
});

test("withMirror keeps caption and tags, replaces only the mirror", () => {
  const text = "{{drawio}} {{-: Text elements in drawing: old }} deploy schema #diagram";
  const updated = withMirror(text, "{{-: Text elements in drawing: new }}");
  assert.equal(updated, "{{drawio}} {{-: Text elements in drawing: new }} deploy schema #diagram");
  assert.equal(withMirror(updated, ""), "{{drawio}} deploy schema #diagram");
  assert.equal(withMirror("caption {{drawio: height=200}} tail", "{{-: Text elements in drawing: a }}"), "caption {{drawio: height=200}} {{-: Text elements in drawing: a }} tail");
  assert.equal(withMirror("{{drawio}} {{-: Text elements in drawing: multi\nline }}", "{{-: Text elements in drawing: n }}"), "{{drawio}} {{-: Text elements in drawing: n }}");
});

test("readDiagram accepts every key spelling", () => {
  for (const prefix of ["drawio/", ":drawio/", "", ":"]) {
    const d = readDiagram({ [`${prefix}xml`]: "<mxfile/>", [`${prefix}instance-id`]: "abc", [`${prefix}svg`]: "<svg/>" });
    assert.equal(d.xml, "<mxfile/>");
    assert.equal(d.svg, "<svg/>");
    assert.equal(d.instanceId, "abc");
    assert.equal(d.version, "1");
  }
  assert.deepEqual(readDiagram(undefined), { instanceId: "", xml: "", svg: "", version: "1" });
  assert.equal(hasDiagramProps({ "image-size": 1 }), false);
  assert.equal(hasDiagramProps({ ":xml": "" }), true);
});

test("mergeDiagramProps keeps foreign props and dedupes ours", () => {
  const merged = mergeDiagramProps(
    { "image-size": { w: 1 }, xml: "old", ":drawio/svg": "old" },
    { instanceId: "id", xml: "<mxfile/>", svg: "<svg/>", version: "" },
  );
  assert.deepEqual(Object.keys(merged).sort(), ["drawio/instance-id", "drawio/svg", "drawio/version", "drawio/xml", "image-size"]);
  assert.equal(merged["drawio/version"], "1");
  assert.equal(merged["drawio/xml"], "<mxfile/>");
});

test("labels are extracted as plain text from mxCell values and UserObject labels", () => {
  assert.deepEqual(extractLabels(FILE), ["Start", "Line one Line two", "[[Project X]] & #todo", "Start", "Line one Line two", "[[Project X]] & #todo"]);
  assert.equal(labelText("&lt;b&gt;bold&lt;/b&gt;&amp;#160;x"), "bold x");
  assert.deepEqual(pageNames(FILE), ["Overview", "Page-2"]);
  assert.equal(isMxFile(FILE), true);
  assert.equal(isMxFile(`<?xml version="1.0"?>\n${MODEL}`), true);
  assert.equal(isMxFile("<svg/>"), false);
  assert.equal(wrapAsMxFile(MODEL).startsWith('<mxfile><diagram name="Page-1"'), true);
  assert.equal(wrapAsMxFile(FILE), FILE);
});

test("isEmptyDiagram sees only the two default cells as empty", () => {
  const empty = '<mxfile><diagram id="a" name="P"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/></root></mxGraphModel></diagram></mxfile>';
  assert.equal(isEmptyDiagram(""), true);
  assert.equal(isEmptyDiagram(empty), true);
  assert.equal(isEmptyDiagram(FILE), false);
  assert.equal(isEmptyDiagram(empty.replace("</root>", '<UserObject label="x" id="2"><mxCell vertex="1" parent="1"/></UserObject></root>')), false);
});

async function deflateRaw(text) {
  const stream = new Blob([encodeURIComponent(text)]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  return Buffer.from(bytes).toString("base64");
}

test("compressed pages are inflated before label extraction", async () => {
  const compressed = await deflateRaw(MODEL);
  const file = `<mxfile><diagram id="a" name="Zip">${compressed}</diagram><diagram id="b" name="Plain">${MODEL}</diagram></mxfile>`;
  assert.equal(await inflateDiagram(compressed), MODEL);
  const expanded = await expandDiagrams(file);
  assert.equal(expanded, `<mxfile><diagram id="a" name="Zip">${MODEL}</diagram><diagram id="b" name="Plain">${MODEL}</diagram></mxfile>`);
  assert.equal(extractLabels(expanded).length, 6);
  assert.equal(await expandDiagrams(FILE), FILE);
});

test("xmlFromSvg reads the content attribute in its three encodings", () => {
  const escaped = FILE.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  assert.equal(xmlFromSvg(`<svg xmlns="http://www.w3.org/2000/svg" content="${escaped}"><g/></svg>`), FILE);
  assert.equal(xmlFromSvg(`<svg content="${encodeURIComponent(FILE)}"/>`), FILE);
  assert.equal(xmlFromSvg(`<svg content="${Buffer.from(unescape(encodeURIComponent(FILE)), "binary").toString("base64")}"/>`), FILE);
  assert.equal(xmlFromSvg("<svg><g/></svg>"), null);
  assert.equal(xmlFromSvg("not svg"), null);
});

function png(chunks) {
  const parts = [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])];
  for (const [type, data] of chunks) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    parts.push(len, Buffer.from(type, "latin1"), data, Buffer.alloc(4));
  }
  return new Uint8Array(Buffer.concat(parts));
}

test("xmlFromPng reads tEXt and zTXt mxfile chunks", async () => {
  const text = Buffer.concat([Buffer.from("mxfile\0", "latin1"), Buffer.from(encodeURIComponent(FILE), "latin1")]);
  const image = png([["IHDR", Buffer.alloc(13)], ["tEXt", text], ["IDAT", Buffer.alloc(0)], ["IEND", Buffer.alloc(0)]]);
  assert.equal(await xmlFromPng(image), FILE);
  const { deflateSync } = await import("node:zlib");
  const z = Buffer.concat([Buffer.from("mxfile\0\0", "latin1"), deflateSync(Buffer.from(encodeURIComponent(FILE), "latin1"))]);
  assert.equal(await xmlFromPng(png([["zTXt", z], ["IEND", Buffer.alloc(0)]])), FILE);
  assert.equal(await xmlFromPng(png([["IEND", Buffer.alloc(0)]])), null);
  assert.equal(await xmlFromPng(new Uint8Array([1, 2, 3])), null);
});

test("protocol helpers parse events and data URIs", () => {
  assert.deepEqual(parseEditorEvent('{"event":"init"}'), { event: "init" });
  assert.deepEqual(parseEditorEvent({ event: "autosave", xml: "<mxfile/>" }), { event: "autosave", xml: "<mxfile/>" });
  assert.equal(parseEditorEvent("ready"), null);
  assert.equal(parseEditorEvent('{"action":"load"}'), null);
  assert.equal(parseEditorEvent(42), null);
  assert.equal(dataUriToText(`data:image/svg+xml;base64,${Buffer.from("<svg/>").toString("base64")}`), "<svg/>");
  assert.equal(dataUriToText("data:text/plain,a%20b"), "a b");
  assert.equal(decodeDataUri("data:image/png;base64,AQID").bytes.length, 3);
  assert.throws(() => decodeDataUri("nope"));
});

test("findRoamLinks recognises pages, tags and block refs", () => {
  assert.deepEqual(findRoamLinks("see [[Project X]] and #todo and #[[multi word]] then ((abcdefghi))"), [
    { kind: "page", target: "Project X" },
    { kind: "page", target: "todo" },
    { kind: "page", target: "multi word" },
    { kind: "block", target: "abcdefghi" },
  ]);
  assert.deepEqual(findRoamLinks("plain text"), []);
  assert.deepEqual(findRoamLinks("C# is not a tag"), []);
  assert.deepEqual(roamLinkFromHref("data:page/id,%5B%5BProject%20X%5D%5D"), { kind: "page", target: "Project X" });
  assert.deepEqual(roamLinkFromHref("[[Project X]]"), { kind: "page", target: "Project X" });
  assert.deepEqual(roamLinkFromHref("((abcdefghi))"), { kind: "block", target: "abcdefghi" });
  assert.deepEqual(roamLinkFromHref("https://roamresearch.com/#/app/graph/page/abcdefghi"), { kind: "block", target: "abcdefghi" });
  assert.deepEqual(roamLinkFromHref("blob:https://roamresearch.com/%5B%5BProject%20X%5D%5D"), { kind: "page", target: "Project X" });
  assert.deepEqual(roamLinkFromHref("blob:https://roamresearch.com/1b2c#todo"), { kind: "page", target: "todo" });
  assert.deepEqual(roamLinkFromHref("#todo"), { kind: "page", target: "todo" });
  assert.equal(roamLinkFromHref("https://example.com"), null);
  assert.equal(roamLinkFromHref("https://example.com/docs#section"), null);
});

test("reference links resolve by uid, Daily Notes pages included", () => {
  assert.deepEqual(roamLinkFromHref(refLink("abcDEF_-9")), { kind: "block", target: "abcDEF_-9" });
  assert.deepEqual(roamLinkFromHref(refLink("12-17-2026")), { kind: "block", target: "12-17-2026" });
  assert.deepEqual(roamLinkFromHref("https://roamresearch.com/#/app/g/page/12-17-2026"), { kind: "block", target: "12-17-2026" });
  assert.equal(roamLinkFromHref("https://example.com/a"), null);
});

test("extractLinks finds distinct shape links, not linkTarget", () => {
  const xml = '<UserObject label="a" link="((abcdefghi))" id="2"><mxCell/></UserObject><object link="https://x.y/?a=1&amp;b=2" linkTarget="_blank" id="3"/><UserObject link="((abcdefghi))"/><UserObject linkTarget="_self"/>';
  assert.deepEqual(extractLinks(xml), ["((abcdefghi))", "https://x.y/?a=1&b=2"]);
});

test("plainRoamText drops reference markup and shortens", () => {
  assert.equal(plainRoamText("{{[[TODO]]}} call [[Jan]] about #budget and #[[Q1 plan]] **now** ((abcdefghi))"), "call Jan about budget and Q1 plan now");
  assert.equal(plainRoamText("see [the site](https://x.y/a_(b)) in C# code"), "see the site in C# code");
  assert.equal(plainRoamText("[[a]] b"), "a b");
  assert.equal([...plainRoamText("x".repeat(200))].length, 80);
  assert.deepEqual(findRoamLinks(plainRoamText("[[A]] #b #[[c d]] ((abcdefghi))")), []);
});

test("mirrorRefs adds each target once and skips what a label already references", () => {
  const page = { uid: "p1", kind: "page", text: "Project X" };
  const block = { uid: "abcdefghi", kind: "block", text: "hello" };
  assert.deepEqual(mirrorRefs(["Start"], [page, page, block]), ["[[Project X]]", "((abcdefghi))"]);
  assert.deepEqual(mirrorRefs(["see [[Project X]]", "((abcdefghi))"], [page, block]), []);
  assert.deepEqual(mirrorRefs(["#todo"], [{ uid: "p2", kind: "page", text: "todo" }]), []);
});

test("rankPages puts exact, then prefix matches first and needs every word", () => {
  const pages = ["My project", "Project plan", "project", "Plan B", "Planned project"].map((title) => ({ title, uid: title }));
  assert.deepEqual(rankPages(pages, "project", 10).map((p) => p.title), ["project", "Project plan", "My project", "Planned project"]);
  assert.deepEqual(rankPages(pages, "project plan", 10).map((p) => p.title), ["Project plan", "Planned project"]);
  assert.deepEqual(rankPages(pages, " ", 10), []);
  assert.ok(new RegExp(escapeRegExp("a.b(c)[d]\\")).test("a.b(c)[d]\\"));
});
