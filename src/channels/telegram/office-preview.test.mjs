import test from 'node:test'
import assert from 'node:assert/strict'
import { deflateRawSync } from 'node:zlib'
import { extractContentPreview } from './office-preview.mjs'
import { classifyPreview, mmFileBlock } from './files.mjs'

function zip(files) {
  const locals = []
  const centrals = []
  let offset = 0
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.from(content)
    const nameBuf = Buffer.from(name)
    const comp = deflateRawSync(data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(8, 8)
    local.writeUInt32LE(comp.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(nameBuf.length, 26)
    const localRec = Buffer.concat([local, nameBuf, comp])
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(8, 10)
    central.writeUInt32LE(comp.length, 20)
    central.writeUInt32LE(data.length, 24)
    central.writeUInt16LE(nameBuf.length, 28)
    central.writeUInt32LE(offset, 42)
    centrals.push(Buffer.concat([central, nameBuf]))
    locals.push(localRec)
    offset += localRec.length
  }
  const centralBuf = Buffer.concat(centrals)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(centrals.length, 8)
  eocd.writeUInt16LE(centrals.length, 10)
  eocd.writeUInt32LE(centralBuf.length, 12)
  eocd.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, centralBuf, eocd])
}

test('extracts docx, xlsx, pptx, pdf and markdown kind', () => {
  assert.equal(classifyPreview('note.md'), 'markdown')
  const docx = zip({
    'word/document.xml': '<w:document><w:body><w:p><w:r><w:t>你好</w:t></w:r></w:p><w:p><w:r><w:t>第二段</w:t></w:r></w:p></w:body></w:document>',
  })
  assert.equal(extractContentPreview(docx, 'a.docx').text, '你好\n第二段')

  const xlsx = zip({
    'xl/sharedStrings.xml': '<sst><si><t>姓名</t></si><si><t>甲</t></si></sst>',
    'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row><c r="A1" t="s"><v>0</v></c><c r="B1"><v>1</v></c></row><row><c r="A2" t="s"><v>1</v></c><c r="B2"><v>2</v></c></row></sheetData></worksheet>',
  })
  const sheet = extractContentPreview(xlsx, 'a.xlsx')
  assert.deepEqual(sheet.rows, [['姓名', '1'], ['甲', '2']])

  const pptx = zip({
    'ppt/slides/slide1.xml': '<p:sld><a:t>封面</a:t><a:t>要点</a:t></p:sld>',
  })
  assert.deepEqual(extractContentPreview(pptx, 'a.pptx').slides, [['封面', '要点']])

  const pdf = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Length 20 >>\nstream\nBT (Hello PDF) Tj ET\nendstream\nendobj\n')
  assert.match(extractContentPreview(pdf, 'a.pdf').text, /Hello PDF/)

  const card = mmFileBlock({
    name: 'a.xlsx', bytes: 10, mimeType: 'application/vnd.ms-excel', previewKind: 'sheet', previewId: 'x',
    text: sheet.text, preview: JSON.stringify({ rows: sheet.rows }),
  })
  assert.deepEqual(card.file.rows, [['姓名', '1'], ['甲', '2']])
})

test('legacy doc keeps readable utf-16 text', () => {
  const got = extractContentPreview(Buffer.from('季度总结', 'utf16le'), 'old.doc')
  assert.equal(got.text, '季度总结')
})


test('OOXML previews decode Chinese decimal/hex references once and preserve invalid references', () => {
  const encoded = '&#27719;&#x603B; &amp; &lt;tag&gt; &#x1F600; &amp;#27719;'
  const expected = '汇总 & <tag> 😀 &#27719;'
  const docx = zip({ 'word/document.xml': `<w:p><w:t>${encoded}</w:t></w:p>` })
  assert.equal(extractContentPreview(docx, 'a.docx').text, expected)
  const pptx = zip({ 'ppt/slides/slide1.xml': `<p:sld><a:t>${encoded}</a:t></p:sld>` })
  assert.deepEqual(extractContentPreview(pptx, 'a.pptx').slides, [[expected]])
  const xlsx = zip({
    'xl/sharedStrings.xml': `<sst><si><t>${encoded}</t></si></sst>`,
    'xl/worksheets/sheet1.xml': '<worksheet><c r="A1" t="s"><v>0</v></c><c r="B1" t="inlineStr"><is><t>&#26085;&#26399;</t></is></c><c r="A2" t="inlineStr"><is><t>&#x110000; &#xD800; &#0; &#bad;</t></is></c></worksheet>',
  })
  const preview = extractContentPreview(xlsx, 'a.xlsx')
  assert.deepEqual(preview.rows, [[expected, '日期'], ['&#x110000; &#xD800; &#0; &#bad;']])
  assert.ok(preview.text.includes('汇总'))
})

function datedSheet(cells, { date1904 = false, extraStyles = '' } = {}) {
  return zip({
    'xl/workbook.xml': `<workbook><workbookPr date1904="${date1904 ? 1 : 0}"/></workbook>`,
    'xl/styles.xml': `<styleSheet><numFmts><numFmt numFmtId="164" formatCode="yyyy-mm-dd hh:mm:ss"/><numFmt numFmtId="165" formatCode="0.00 &quot;days&quot;"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="164"/><xf numFmtId="21"/><xf numFmtId="46"/><xf numFmtId="165"/>${extraStyles}</cellXfs></styleSheet>`,
    'xl/worksheets/sheet1.xml': `<worksheet><sheetData>${cells}</sheetData></worksheet>`,
  })
}

test('Excel preview uses styles for dates/datetimes but retains ordinary numeric IDs', () => {
  const xlsx = datedSheet('<row><c r="A1" t="inlineStr"><is><t>&#27719;&#24635;</t></is></c><c r="B1" t="inlineStr"><is><t>&#26085;&#26399;</t></is></c></row><row><c r="A2"><v>1883245407469475</v></c><c r="B2" s="2"><v>46356.78810185185</v></c><c r="C2" s="1"><v>46356.78810185185</v></c><c r="D2" s="5"><v>46356.78810185185</v></c></row>')
  const got = extractContentPreview(xlsx, 'a.xlsx')
  assert.deepEqual(got.rows, [
    ['汇总', '日期'],
    ['1883245407469475', '2026-11-30 18:54:52', '2026-11-30', '46356.78810185185'],
  ])
  const card = mmFileBlock({ name: 'a.xlsx', bytes: 1, previewKind: 'sheet', text: got.text, preview: JSON.stringify({ rows: got.rows }) })
  assert.equal(card.file.rows[1][1], '2026-11-30 18:54:52')
  assert.ok(card.file.text.includes('汇总'))
})

test('Excel date handling respects workbook epoch, historical leap-day and time/duration formats', () => {
  const cells = '<c r="A1" s="1"><v>1</v></c><c r="B1" s="1"><v>59</v></c><c r="C1" s="1"><v>60</v></c><c r="D1" s="1"><v>61</v></c><c r="E1" s="3"><v>0.5</v></c><c r="F1" s="4"><v>1.5</v></c>'
  assert.deepEqual(extractContentPreview(datedSheet(cells), 'a.xlsx').rows, [[
    '1900-01-01', '1900-02-28', '1900-02-29', '1900-03-01', '12:00:00', '36:00:00',
  ]])
  const mac = datedSheet('<c r="A1" s="1"><v>0</v></c><c r="B1" s="2"><v>0.5</v></c>', { date1904: true })
  assert.deepEqual(extractContentPreview(mac, 'a.xlsx').rows, [['1904-01-01', '1904-01-01 12:00:00']])
})

test('date styles never coerce strings, booleans, errors or invalid serials', () => {
  const xlsx = datedSheet('<c r="A1" s="1" t="str"><v>46356</v></c><c r="B1" s="1" t="b"><v>1</v></c><c r="C1" s="1" t="e"><v>#VALUE!</v></c><c r="D1" s="1"><v>9999999999</v></c><c r="E1" s="1"><v>-1</v></c><c r="F1" s="1"><v>NaN</v></c>')
  assert.deepEqual(extractContentPreview(xlsx, 'a.xlsx').rows, [['46356', '1', '#VALUE!', '9999999999', '-1', 'NaN']])
})
