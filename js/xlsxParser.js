import { diffDays, formatDateStr } from './dateUtils.js';

const PUBLIC_PATTERNS = [
  { regex: /公共用户故事/i, reason: '公共用户故事' },
  { regex: /项目类会议|晨会\/周会/i, reason: '常驻会议任务' },
  { regex: /202\d年技术预研/i, reason: '年度技术预研' },
  { regex: /202\d年知识沉淀/i, reason: '年度知识沉淀' },
  { regex: /202\d年.*轮值处理客户问题|202\d年处理.*客户问题/i, reason: '年度客诉轮值' },
  { regex: /上线准备及配合/i, reason: '年度上线配合' },
  { regex: /BUG复现\+BUG验证/i, reason: '年度缺陷管理池' },
  { regex: /项目管理202\d/i, reason: '年度项目管理' },
];

function detectPublicRoutine(name, durationDays) {
  for (const p of PUBLIC_PATTERNS) {
    if (p.regex.test(name)) {
      return { isPublic: true, reason: p.reason };
    }
  }
  if (durationDays !== null && durationDays >= 90) {
    return { isPublic: true, reason: `超长跨度(${durationDays}天)` };
  }
  return { isPublic: false, reason: null };
}

/**
 * Convert Excel serial date number (1900 date system) to YYYY-MM-DD
 */
function excelSerialToDateStr(serial) {
  const num = Number(serial);
  if (Number.isNaN(num) || num < 20000 || num > 80000) return null;
  // Excel epoch is 1899-12-30 (accounting for Lotus 1-2-3 1900 leap year bug)
  const utcDays = Math.floor(num) - 25569;
  const date = new Date(utcDays * 86400 * 1000);
  if (Number.isNaN(date.getTime())) return null;
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function normalizeDateValue(val) {
  if (val === null || val === undefined || val === '') return null;
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return formatDateStr(val);
  }
  if (typeof val === 'number') {
    return excelSerialToDateStr(val);
  }
  const str = String(val).trim();
  if (!str) return null;
  // Numeric string representing Excel serial date (e.g. "46364" or "46364.5")
  if (/^\d{5}(\.\d+)?$/.test(str)) {
    return excelSerialToDateStr(Number(str));
  }
  const match = str.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
  if (match) {
    const y = Number(match[1]);
    const m = Number(match[2]);
    const d = Number(match[3]);
    if (y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }
  return null;
}

function normalizeNumber(val) {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isNaN(n) ? null : n;
}

/**
 * Full RFC-4180 CSV parser handling quoted fields, embedded commas, escaped quotes, CRLF/LF
 */
export function parseCsvMatrix(text) {
  const clean = text.replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (clean[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => String(cell).trim() !== ''));
}

/**
 * Pure-JS ZIP reader using native Web Streams DecompressionStream('deflate-raw')
 * Reads standard .xlsx (Office Open XML) archives directly in browser with zero external deps!
 */
async function unzipXlsxEntries(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  const view = new DataView(arrayBuffer);

  // Locate End of Central Directory (signature 0x06054b50)
  let eocdOffset = -1;
  const minOffset = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('文件不是有效的 .xlsx（ZIP/OOXML）格式，若为旧版 .xls 请另存为 .xlsx 或 .csv 后上传');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder('utf-8');
  const files = new Map();

  let offset = cdOffset;
  for (let i = 0; i < totalEntries; i++) {
    if (view.getUint32(offset, true) !== 0x02014b50) break;
    const method = view.getUint16(offset + 10, true);
    const compSize = view.getUint32(offset + 20, true);
    const nameLen = view.getUint16(offset + 28, true);
    const extraLen = view.getUint16(offset + 30, true);
    const commentLen = view.getUint16(offset + 32, true);
    const localHeaderOffset = view.getUint32(offset + 42, true);

    const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLen));
    offset += 46 + nameLen + extraLen + commentLen;

    // Only extract XML files we actually need for speed
    if (!name.endsWith('.xml') && !name.endsWith('.rels')) continue;

    const lNameLen = view.getUint16(localHeaderOffset + 26, true);
    const lExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + lNameLen + lExtraLen;
    const compBytes = bytes.subarray(dataStart, dataStart + compSize);

    let outBytes;
    if (method === 0) {
      outBytes = compBytes;
    } else if (method === 8) {
      if (typeof DecompressionStream === 'undefined') {
        throw new Error('当前浏览器版本不支持原生解压 .xlsx，请升级浏览器或导出为 .csv 格式上传');
      }
      const ds = new DecompressionStream('deflate-raw');
      const writer = ds.writable.getWriter();
      writer.write(compBytes);
      writer.close();
      const buf = await new Response(ds.readable).arrayBuffer();
      outBytes = new Uint8Array(buf);
    } else {
      continue;
    }

    files.set(name, decoder.decode(outBytes));
  }

  return files;
}

function colRefToIndex(ref) {
  const letters = ref.replace(/[^A-Z]/gi, '').toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i++) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return col - 1;
}

function parseSharedStrings(xmlText) {
  if (!xmlText) return [];
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  const siNodes = doc.getElementsByTagName('si');
  const strings = [];
  for (let i = 0; i < siNodes.length; i++) {
    const tNodes = siNodes[i].getElementsByTagName('t');
    let text = '';
    for (let j = 0; j < tNodes.length; j++) {
      text += tNodes[j].textContent || '';
    }
    strings.push(text);
  }
  return strings;
}

function parseSheetXmlToMatrix(sheetXml, sharedStrings) {
  const doc = new DOMParser().parseFromString(sheetXml, 'application/xml');
  const rowNodes = doc.getElementsByTagName('row');
  const matrix = [];

  for (let i = 0; i < rowNodes.length; i++) {
    const rowNode = rowNodes[i];
    const cellNodes = rowNode.getElementsByTagName('c');
    const rowArr = [];

    for (let j = 0; j < cellNodes.length; j++) {
      const c = cellNodes[j];
      const ref = c.getAttribute('r');
      const colIdx = ref ? colRefToIndex(ref) : j;
      const cellType = c.getAttribute('t');
      let value = '';

      if (cellType === 's') {
        const vNode = c.getElementsByTagName('v')[0];
        const idx = vNode ? Number(vNode.textContent) : -1;
        value = idx >= 0 && idx < sharedStrings.length ? sharedStrings[idx] : '';
      } else if (cellType === 'inlineStr') {
        const tNodes = c.getElementsByTagName('t');
        for (let k = 0; k < tNodes.length; k++) {
          value += tNodes[k].textContent || '';
        }
      } else if (cellType === 'str' || cellType === 'b') {
        const vNode = c.getElementsByTagName('v')[0];
        value = vNode ? vNode.textContent || '' : '';
      } else {
        const vNode = c.getElementsByTagName('v')[0];
        if (vNode && vNode.textContent !== null) {
          value = vNode.textContent;
        }
      }

      rowArr[colIdx] = value;
    }

    if (rowArr.some((v) => v !== undefined && String(v).trim() !== '')) {
      matrix.push(rowArr);
    }
  }

  return matrix;
}

export function matrixToTasks(matrix) {
  if (!matrix || matrix.length < 2) return [];

  // Find header row (first row containing 任务名称 or 负责人 or 状态)
  let headerRowIdx = 0;
  for (let i = 0; i < Math.min(5, matrix.length); i++) {
    const joined = matrix[i].map((c) => String(c || '')).join('|');
    if (/(任务名称|负责人|预计开始时间|任务编号)/.test(joined)) {
      headerRowIdx = i;
      break;
    }
  }

  const headers = matrix[headerRowIdx].map((h) =>
    String(h || '').replace(/^\uFEFF/, '').trim()
  );

  const colIndex = (candidates) => {
    for (const c of candidates) {
      const idx = headers.indexOf(c);
      if (idx !== -1) return idx;
    }
    for (const c of candidates) {
      const idx = headers.findIndex((h) => h.includes(c));
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const idxSeq = colIndex(['序号', 'No', '#']);
  const idxCode = colIndex(['任务编号', '编号', 'Task ID']);
  const idxName = colIndex(['任务名称', '名称', '标题', 'Task Name']);
  const idxStatus = colIndex(['状态', '任务状态', 'Status']);
  const idxType = colIndex(['任务类型', '类型', 'Type']);
  const idxOwner = colIndex(['负责人', '指派人', '处理人', '人员', 'Owner', 'Assignee']);
  const idxParticipants = colIndex(['参与人', '协助人', 'Participants']);
  const idxIteration = colIndex(['迭代阶段', '迭代', 'Sprint']);
  const idxPlannedDays = colIndex(['计划人天', '人天', '工时', '预估人天']);
  const idxStart = colIndex(['预计开始时间', '开始时间', '计划开始时间', 'Start Date']);
  const idxEnd = colIndex(['预计结束时间', '结束时间', '计划结束时间', 'End Date']);
  const idxRemark = colIndex(['备注', '说明', 'Remark']);
  const idxTeam = colIndex(['项目组', '团队', '部门', 'Team']);
  const idxProject = colIndex(['所属项目', '项目', 'Project']);
  const idxProduct = colIndex(['产品', '产品线', 'Product']);
  const idxCreatedAt = colIndex(['创建时间', 'Created At']);

  const readStr = (r, idx) =>
    idx >= 0 && r[idx] !== undefined && r[idx] !== null ? String(r[idx]).trim() : '';

  const tasks = [];
  for (let i = headerRowIdx + 1; i < matrix.length; i++) {
    const r = matrix[i];
    const name = readStr(r, idxName);
    const taskCode = readStr(r, idxCode);
    if (!name && !taskCode) continue;

    const seq = readStr(r, idxSeq) || String(i - headerRowIdx);
    const status = readStr(r, idxStatus) || '未知';
    const type = readStr(r, idxType);
    const owner = readStr(r, idxOwner);
    const participants = readStr(r, idxParticipants);
    const iteration = readStr(r, idxIteration);
    const plannedDays = idxPlannedDays >= 0 ? normalizeNumber(r[idxPlannedDays]) : null;
    let startDate = idxStart >= 0 ? normalizeDateValue(r[idxStart]) : null;
    let endDate = idxEnd >= 0 ? normalizeDateValue(r[idxEnd]) : null;
    const remark = readStr(r, idxRemark);
    const team = readStr(r, idxTeam);
    const project = readStr(r, idxProject);
    const product = readStr(r, idxProduct);
    const createdAt = readStr(r, idxCreatedAt);

    let dateSwapped = false;
    if (startDate && endDate && startDate > endDate) {
      const tmp = startDate;
      startDate = endDate;
      endDate = tmp;
      dateSwapped = true;
    }

    const hasScheduleRange = Boolean(startDate && endDate);
    const durationDays =
      hasScheduleRange && startDate && endDate ? diffDays(startDate, endDate) + 1 : null;
    const pub = detectPublicRoutine(name, durationDays);

    tasks.push({
      id: `${taskCode || 'ROW'}-${seq}-${i}`,
      seq,
      taskCode,
      name,
      status,
      type,
      owner,
      participants,
      iteration,
      plannedDays,
      startDate,
      endDate,
      remark,
      team,
      project,
      product,
      createdAt,
      isPublicRoutine: pub.isPublic,
      publicReason: pub.reason,
      hasScheduleRange,
      durationDays,
      dateSwapped,
    });
  }

  return tasks;
}

export function parseCsvText(csvText) {
  const matrix = parseCsvMatrix(csvText);
  return matrixToTasks(matrix);
}

export async function parseFileBuffer(buffer, filename) {
  const lower = String(filename || '').toLowerCase();

  if (lower.endsWith('.csv') || lower.endsWith('.txt')) {
    let text = new TextDecoder('utf-8').decode(buffer);
    if (text.includes('\uFFFD')) {
      try {
        text = new TextDecoder('gbk').decode(buffer);
      } catch {
        // Fallback to UTF-8
      }
    }
    return {
      tasks: parseCsvText(text),
      sheetName: 'CSV 工作表',
    };
  }

  if (lower.endsWith('.xlsx')) {
    const entries = await unzipXlsxEntries(buffer);
    const sharedStrings = parseSharedStrings(entries.get('xl/sharedStrings.xml'));

    // Find first worksheet XML
    let sheetKey = entries.has('xl/worksheets/sheet1.xml')
      ? 'xl/worksheets/sheet1.xml'
      : Array.from(entries.keys())
          .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
          .sort()[0];

    if (!sheetKey) {
      throw new Error('未在 Excel 文件中找到有效的工作表（xl/worksheets/sheet1.xml）');
    }

    // Try extracting sheet name from workbook.xml
    let sheetName = 'Sheet1';
    const wbXml = entries.get('xl/workbook.xml');
    if (wbXml) {
      const wbDoc = new DOMParser().parseFromString(wbXml, 'application/xml');
      const firstSheet = wbDoc.getElementsByTagName('sheet')[0];
      if (firstSheet && firstSheet.getAttribute('name')) {
        sheetName = firstSheet.getAttribute('name');
      }
    }

    const matrix = parseSheetXmlToMatrix(entries.get(sheetKey), sharedStrings);
    return {
      tasks: matrixToTasks(matrix),
      sheetName,
    };
  }

  throw new Error('不支持的文件格式，请放入 .xlsx 或 .csv 文件（旧版 .xls 请另存为 .xlsx）');
}

export async function parseUploadedFile(file) {
  const buffer = await file.arrayBuffer();
  return parseFileBuffer(buffer, file.name);
}
