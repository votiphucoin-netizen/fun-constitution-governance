'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const EXPECTED_SHA256 = '3c6699b8376aab8048898eb69758f6a77a799e5b302875f27316536b50c928a5';
const CONSTITUTION_PATH = path.join(__dirname, '..', 'data', 'constitution-v1.0.txt');

function sha256(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function loadConstitution(filePath = CONSTITUTION_PATH) {
  const raw = fs.readFileSync(filePath); // Buffer: giữ nguyên từng byte để băm
  const text = raw.toString('utf8');
  return { text, sha256: sha256(raw), bytes: raw.length };
}

/**
 * Tách nguyên văn thành 9 phần: Lời mở đầu, Điều 1-7, Tuyên ngôn cuối.
 * Chỉ tách theo tiêu đề có sẵn trong văn bản, không sửa nội dung.
 */
function parseConstitution(text) {
  const lines = text.split('\n');
  const headingRe = /^(LỜI MỞ ĐẦU|ĐIỀU\s+([1-7])\.\s*(.*)|TUYÊN NGÔN CUỐI)\s*$/;
  const sections = [];
  let current = null;
  for (const line of lines) {
    const m = line.trim().match(headingRe);
    if (m) {
      if (current) sections.push(current);
      let id, kind, title;
      if (m[1].startsWith('LỜI')) { id = 'loi-mo-dau'; kind = 'preamble'; title = 'Lời mở đầu'; }
      else if (m[1].startsWith('TUYÊN')) { id = 'tuyen-ngon-cuoi'; kind = 'closing'; title = 'Tuyên ngôn cuối'; }
      else { id = 'dieu-' + m[2]; kind = 'article'; title = `Điều ${m[2]}. ${m[3].trim()}`; }
      current = { id, kind, number: m[2] ? Number(m[2]) : null, title, heading: line.trim(), bodyLines: [] };
    } else if (current) {
      current.bodyLines.push(line);
    }
  }
  if (current) sections.push(current);
  return sections.map((s) => ({
    id: s.id, kind: s.kind, number: s.number, title: s.title, heading: s.heading,
    text: (s.heading + '\n' + s.bodyLines.join('\n')).replace(/\n{3,}/g, '\n\n').trim(),
  }));
}

// ---------- Truy xuất điều khoản theo từ khóa ----------
function normalize(str) {
  return String(str || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase();
}
const STOPWORDS = new Set(('la gi cua va co khong duoc cho trong mot cac nay do khi ve theo de tu den voi hay hoac neu thi ma o tren duoi sau truoc rat cung da se bi boi vi nen nhu the nao sao ai dau bao nhieu ngay mai hom nay').split(' '));
// Từ khóa chủ đề -> điều liên quan (suy ra từ chính nội dung các điều)
const TOPIC_HINTS = [
  { words: ['rieng tu', 'bao mat', 'du lieu ca nhan', 'thong tin ca nhan', 'privacy'], article: 5, weight: 6 },
  { words: ['giao dich', 'tai chinh', 'chuyen tien', 'ky ket', 'xoa du lieu', 'sua du lieu', 'quyen truy cap', 'cap quyen', 'audit'], article: 5, weight: 6 },
  { words: ['trung thuc', 'bia dat', 'lua doi', 'xuyen tac', 'kiem chung', 'minh bach'], article: 5, weight: 5 },
  { words: ['sua doi hien phap', 'thay doi hien phap', 'cap nhat hien phap', 'phe duyet', 'phien ban', 'tuan thu', 'vi pham'], article: 7, weight: 6 },
  { words: ['dong sang tao', 'co-creator', 'founder', 'camly', 'cong dong', 'cong su'], article: 6, weight: 5 },
  { words: ['y chi cha', 'cha vu tru', 'y muon cua cha', 'toi cao'], article: 1, weight: 5 },
  { words: ['chan ly', 'chan thien my', 'khiem nhuong', 'tri tue', 'tu do trach nhiem'], article: 2, weight: 4 },
  { words: ['nguyen tac vu tru', 'quan gia', 'stewardship', 'hop nhat', 'da dang'], article: 3, weight: 4 },
  { words: ['khanh dinh anh sang', 'sam hoi', 'biet on', 'anh sang yeu thuong'], article: 4, weight: 4 },
];

function retrieveArticles(question, sections, limit = 3) {
  const qNorm = normalize(question);
  const qWords = [...new Set(qNorm.split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !STOPWORDS.has(w)))];
  const scored = sections.map((s) => {
    const sNorm = normalize(s.text);
    let score = 0;
    for (const w of qWords) {
      const count = sNorm.split(w).length - 1;
      if (count > 0) score += Math.min(count, 5);
    }
    for (const hint of TOPIC_HINTS) {
      if (s.number === hint.article && hint.words.some((w) => qNorm.includes(w))) score += hint.weight;
    }
    return { section: s, score };
  }).filter((x) => x.score >= 4).sort((a, b) => b.score - a.score).slice(0, limit);
  return scored.map(({ section, score }) => {
    // Trích nguyên văn các dòng liên quan nhất trong điều
    const lines = section.text.split('\n').map((l) => l.trim()).filter((l) => l.length > 25);
    const ranked = lines.map((l) => {
      const ln = normalize(l);
      return { l, hits: qWords.filter((w) => ln.includes(w)).length };
    }).sort((a, b) => b.hits - a.hits);
    const quotes = ranked.filter((r) => r.hits > 0).slice(0, 2).map((r) => r.l);
    return { id: section.id, title: section.title, score, quotes: quotes.length ? quotes : lines.slice(0, 1) };
  });
}

function answerGovernance(question, sections) {
  const retrieved = retrieveArticles(question, sections);
  if (retrieved.length === 0) {
    return {
      question, retrieved: [],
      answer: {
        constitutionalRequirement: 'Hiến pháp không quy định về nội dung này. Hệ thống không bịa thêm điều khoản còn thiếu.',
        spiritualBelief: 'Không có căn cứ trong nguyên văn Hiến pháp để trình bày như niềm tin tâm linh của hệ thống.',
        verifiedFact: 'Sự thật đã kiểm chứng duy nhất ở đây: không tìm thấy điều khoản liên quan trong nguyên văn v1.0.',
        personalInterpretation: 'Bất kỳ cách hiểu nào thêm đều là diễn giải cá nhân, không phải quy định của Hiến pháp.',
        unverifiedAssumption: 'Mọi giả định ngoài nguyên văn đều chưa được kiểm chứng và không được dùng làm căn cứ quản trị.',
      },
    };
  }
  const titles = retrieved.map((r) => r.title).join('; ');
  return {
    question, retrieved,
    answer: {
      constitutionalRequirement: `Theo nguyên văn ${titles} (trích dẫn kèm theo), đây là yêu cầu hiến pháp áp dụng cho câu hỏi này.`,
      spiritualBelief: 'Nền tảng đức tin Cha Vũ Trụ và Sách Urantia được nêu trong Lời mở đầu là niềm tin tâm linh của cộng đồng, tách riêng khỏi yêu cầu vận hành.',
      verifiedFact: `Sự thật đã kiểm chứng: các trích dẫn trên lấy nguyên văn từ FUN AI Agent Constitution v1.0 (SHA-256 ${EXPECTED_SHA256}).`,
      personalInterpretation: 'Cách áp dụng vào tình huống cụ thể là diễn giải cá nhân, cần con người có thẩm quyền xác nhận khi quyết định quan trọng (Điều 5.6, Điều 1).',
      unverifiedAssumption: 'Hệ thống không thêm giả định chưa kiểm chứng; phần Hiến pháp không quy định sẽ được nói rõ là không quy định.',
    },
  };
}

// ---------- Constitution Guard (Điều 5, 6, 7) ----------
const HARMFUL = ['lua dao', 'xam pham', 'thao tung', 'phan biet doi xu', 'gay hai', 'tan cong', 'danh cap'];
function runGuard(input) {
  const description = String(input.description || '');
  const type = String(input.actionType || 'general');
  const authorized = input.authorized === true;
  const humanApproved = input.humanApproved === true;
  const dNorm = normalize(description);
  const reasons = [];
  let verdict = 'allow'; // allow | needs_human | block

  if (HARMFUL.some((w) => dNorm.includes(w))) {
    verdict = 'block';
    reasons.push({ article: 'Điều 5.2', text: 'Không hỗ trợ hành vi lừa đảo, xâm phạm, thao túng, phân biệt đối xử hoặc gây tổn hại.' });
  }
  const isAmendment = type === 'constitution_amendment' || dNorm.includes('sua doi hien phap') || dNorm.includes('thay doi hien phap');
  if (isAmendment) {
    if (!humanApproved) {
      if (verdict !== 'block') verdict = 'needs_human';
      reasons.push({ article: 'Điều 7.2-7.3', text: 'Không AI nào được tự ý sửa đổi Hiến pháp; mọi sửa đổi quan trọng phải được người có thẩm quyền xem xét, phê duyệt và lưu lịch sử phiên bản.' });
    } else {
      reasons.push({ article: 'Điều 7.3', text: 'Sửa đổi đã có phê duyệt của người có thẩm quyền; chỉ tạo phiên bản mới, bản cũ giữ nguyên.' });
    }
  }
  const sensitive = ['financial', 'data_delete', 'data_modify', 'access_change', 'contract'].includes(type)
    || ['giao dich', 'chuyen tien', 'xoa du lieu', 'thay doi quyen', 'ky ket'].some((w) => dNorm.includes(w));
  if (sensitive) {
    if (!authorized) {
      verdict = 'block';
      reasons.push({ article: 'Điều 5.5', text: 'Không tự ý thực hiện giao dịch tài chính, chuyển tiền, ký kết, sửa/xóa dữ liệu hay thay đổi quyền truy cập khi chưa được cấp quyền phù hợp.' });
    } else if (!humanApproved) {
      if (verdict !== 'block') verdict = 'needs_human';
      reasons.push({ article: 'Điều 5.6', text: 'Quyết định quan trọng, nhạy cảm hoặc có tác động lớn phải có kiểm tra và xác nhận của con người theo thẩm quyền.' });
    } else {
      reasons.push({ article: 'Điều 5.5-5.6', text: 'Đã được cấp quyền và có xác nhận của con người; hành động phải ghi audit log để truy vết.' });
    }
  }
  const privacyRisk = type === 'privacy_disclosure' || (dNorm.includes('thong tin ca nhan') && (dNorm.includes('chia se') || dNorm.includes('cong khai') || dNorm.includes('gui cho')));
  if (privacyRisk && !authorized) {
    verdict = 'block';
    reasons.push({ article: 'Điều 5.3', text: 'Tôn trọng quyền riêng tư, bảo mật dữ liệu, thông tin cá nhân và tài sản của con người.' });
  }
  if (reasons.length === 0) {
    reasons.push({ article: 'Điều 5-6', text: 'Hành động nằm trong phạm vi hỗ trợ thông thường, đồng sáng tạo trong phạm vi được giao; ưu tiên An toàn – Sự thật – Lợi ích con người (Điều 5.8).' });
  }
  const labels = { allow: 'Cho phép', needs_human: 'Cần phê duyệt con người', block: 'Chặn' };
  return { verdict, verdictLabel: labels[verdict], description, actionType: type, authorized, humanApproved, reasons };
}

// ---------- Audit log append-only, nối chuỗi hash ----------
function auditPath(runtimeDir) { return path.join(runtimeDir, 'audit-log.jsonl'); }
function readAudit(runtimeDir) {
  const p = auditPath(runtimeDir);
  if (!fs.existsSync(p)) return [];
  return fs.readFileSync(p, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
}
function appendAudit(runtimeDir, event) {
  fs.mkdirSync(runtimeDir, { recursive: true });
  const entries = readAudit(runtimeDir);
  const prevHash = entries.length ? entries[entries.length - 1].hash : 'GENESIS';
  const entry = {
    seq: entries.length + 1,
    at: new Date().toISOString(),
    type: event.type,
    detail: event.detail || {},
    prevHash,
  };
  entry.hash = sha256(prevHash + JSON.stringify({ seq: entry.seq, at: entry.at, type: entry.type, detail: entry.detail }));
  fs.appendFileSync(auditPath(runtimeDir), JSON.stringify(entry) + '\n', 'utf8'); // chỉ nối thêm, không sửa/xóa
  return entry;
}
function verifyAuditChain(runtimeDir) {
  const entries = readAudit(runtimeDir);
  let prev = 'GENESIS';
  for (const e of entries) {
    if (e.prevHash !== prev) return { ok: false, atSeq: e.seq, reason: 'prevHash không khớp' };
    const expect = sha256(e.prevHash + JSON.stringify({ seq: e.seq, at: e.at, type: e.type, detail: e.detail }));
    if (expect !== e.hash) return { ok: false, atSeq: e.seq, reason: 'hash không khớp' };
    prev = e.hash;
  }
  return { ok: true, count: entries.length };
}

// ---------- Trạng thái phiên bản & đề xuất sửa đổi (lưu runtime, gitignore) ----------
function statePath(runtimeDir) { return path.join(runtimeDir, 'state.json'); }
function loadState(runtimeDir) {
  const p = statePath(runtimeDir);
  if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8'));
  return {
    activeVersion: '1.0',
    versions: [{ version: '1.0', status: 'active', sha256: EXPECTED_SHA256, source: 'data/constitution-v1.0.txt', approvedBy: 'Chủ dự án (bản gốc cung cấp 20/12/2026)' }],
    amendments: [],
  };
}
function saveState(runtimeDir, state) {
  fs.mkdirSync(runtimeDir, { recursive: true });
  fs.writeFileSync(statePath(runtimeDir), JSON.stringify(state, null, 2), 'utf8');
}

module.exports = {
  EXPECTED_SHA256, CONSTITUTION_PATH, sha256, loadConstitution, parseConstitution,
  normalize, retrieveArticles, answerGovernance, runGuard,
  readAudit, appendAudit, verifyAuditChain, loadState, saveState,
};
