'use strict';
/**
 * FUN Constitution Knowledge and Governance System (bản dựng lại tương đương, Node thuần).
 * Chạy: node server.js   |   Kiểm thử: node --test
 * Phê duyệt sửa đổi cần biến môi trường OWNER_TOKEN (không hardcode, không commit .env).
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const gov = require('./lib/governance');

const PUBLIC_DIR = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };

function createApp(options = {}) {
  const runtimeDir = options.runtimeDir || process.env.RUNTIME_DIR || path.join(__dirname, 'runtime');
  const ownerToken = options.ownerToken !== undefined ? options.ownerToken : (process.env.OWNER_TOKEN || '');
  const constitution = gov.loadConstitution();
  const sections = gov.parseConstitution(constitution.text);

  function activeText(state) {
    if (state.activeVersion === '1.0') return constitution.text;
    const v = state.versions.find((x) => x.version === state.activeVersion);
    if (v && v.file) {
      const p = path.join(runtimeDir, v.file);
      if (fs.existsSync(p)) return fs.readFileSync(p, 'utf8');
    }
    return constitution.text;
  }
  function isOwner(req) {
    if (!ownerToken) return false;
    const given = String(req.headers['x-owner-token'] || '');
    const a = Buffer.from(given), b = Buffer.from(ownerToken);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  // Bảng route tường minh. KHÔNG có route sửa/xóa nguyên văn hay audit log (chỉ GET/POST tạo mới).
  const routes = [
    { method: 'GET', pattern: /^\/api\/overview$/, handler(req, res, send) {
      const state = gov.loadState(runtimeDir);
      send(200, {
        title: 'FUN AI Agent Constitution', activeVersion: state.activeVersion,
        versions: state.versions, sectionCount: sections.length,
        sha256: constitution.sha256, expectedSha256: gov.EXPECTED_SHA256,
        hashMatches: constitution.sha256 === gov.EXPECTED_SHA256,
        pendingAmendments: state.amendments.filter((a) => a.status === 'pending').length,
        auditEvents: gov.readAudit(runtimeDir).length,
        ownerApprovalConfigured: Boolean(ownerToken),
        limitsNote: 'Giới hạn thật: quyền phê duyệt dựa trên OWNER_TOKEN do chủ sở hữu tự quản; hệ thống không tuyên bố bất biến tuyệt đối hay tuân thủ hoàn hảo. Constitution Guard là kiểm tra theo quy tắc minh bạch đối chiếu Điều 5, 6, 7.',
      });
    } },
    { method: 'GET', pattern: /^\/api\/document$/, handler(req, res, send, url) {
      const state = gov.loadState(runtimeDir);
      const version = url.searchParams.get('version') || state.activeVersion;
      if (version === '1.0') return send(200, { version, sha256: constitution.sha256, text: constitution.text });
      const v = state.versions.find((x) => x.version === version);
      if (!v || !v.file) return send(404, { error: 'Không tìm thấy phiên bản ' + version });
      const text = fs.readFileSync(path.join(runtimeDir, v.file), 'utf8');
      send(200, { version, sha256: gov.sha256(Buffer.from(text, 'utf8')), text });
    } },
    { method: 'GET', pattern: /^\/api\/articles$/, handler(req, res, send) {
      const state = gov.loadState(runtimeDir);
      send(200, { version: state.activeVersion, articles: gov.parseConstitution(activeText(state)) });
    } },
    { method: 'POST', pattern: /^\/api\/ask$/, handler(req, res, send, url, body) {
      const question = String(body.question || '').trim();
      if (!question) return send(400, { error: 'Thiếu câu hỏi.' });
      const state = gov.loadState(runtimeDir);
      const result = gov.answerGovernance(question, gov.parseConstitution(activeText(state)));
      gov.appendAudit(runtimeDir, { type: 'governance_question', detail: { question, retrieved: result.retrieved.map((r) => r.id) } });
      send(200, result);
    } },
    { method: 'POST', pattern: /^\/api\/guard$/, handler(req, res, send, url, body) {
      if (!String(body.description || '').trim()) return send(400, { error: 'Thiếu mô tả hành động.' });
      const result = gov.runGuard(body);
      gov.appendAudit(runtimeDir, { type: 'guard_check', detail: { description: result.description, actionType: result.actionType, verdict: result.verdict } });
      send(200, result);
    } },
    { method: 'GET', pattern: /^\/api\/amendments$/, handler(req, res, send) {
      send(200, { amendments: gov.loadState(runtimeDir).amendments });
    } },
    { method: 'POST', pattern: /^\/api\/amendments$/, handler(req, res, send, url, body) {
      const proposedText = String(body.proposedText || '').trim();
      const reason = String(body.reason || '').trim();
      if (!proposedText || !reason) return send(400, { error: 'Cần toàn văn đề xuất và lý do.' });
      const state = gov.loadState(runtimeDir);
      const amendment = {
        id: 'amd-' + Date.now().toString(36), status: 'pending',
        proposedVersion: String(body.proposedVersion || '').trim() || null,
        reason, proposedText, proposedSha256: gov.sha256(Buffer.from(proposedText, 'utf8')),
        createdAt: new Date().toISOString(),
      };
      state.amendments.push(amendment);
      gov.saveState(runtimeDir, state); // đề xuất KHÔNG đổi phiên bản hiện hành
      gov.appendAudit(runtimeDir, { type: 'amendment_proposed', detail: { id: amendment.id, proposedSha256: amendment.proposedSha256 } });
      send(201, { amendment, activeVersion: state.activeVersion });
    } },
    { method: 'POST', pattern: /^\/api\/amendments\/([^/]+)\/(approve|reject)$/, handler(req, res, send, url, body, match) {
      if (!ownerToken) return send(503, { error: 'Chưa đặt OWNER_TOKEN nên phê duyệt đang tắt. Chủ sở hữu đặt biến môi trường OWNER_TOKEN rồi khởi động lại.' });
      if (!isOwner(req)) return send(403, { error: 'Sai hoặc thiếu OWNER_TOKEN. Chỉ chủ sở hữu (con người) mới phê duyệt được.' });
      const [, id, action] = match;
      const state = gov.loadState(runtimeDir);
      const amendment = state.amendments.find((a) => a.id === id);
      if (!amendment) return send(404, { error: 'Không tìm thấy đề xuất ' + id });
      if (amendment.status !== 'pending') return send(409, { error: 'Đề xuất đã được xử lý: ' + amendment.status });
      if (action === 'reject') {
        amendment.status = 'rejected';
        gov.saveState(runtimeDir, state);
        gov.appendAudit(runtimeDir, { type: 'amendment_rejected', detail: { id } });
        return send(200, { amendment, activeVersion: state.activeVersion });
      }
      // Phê duyệt: tạo phiên bản MỚI, bản cũ chuyển superseded và giữ nguyên file.
      const newVersion = amendment.proposedVersion || (parseFloat(state.activeVersion) + 0.1).toFixed(1);
      if (state.versions.some((v) => v.version === newVersion)) return send(409, { error: 'Phiên bản ' + newVersion + ' đã tồn tại, không ghi đè.' });
      const relFile = path.join('versions', 'constitution-v' + newVersion + '.txt');
      fs.mkdirSync(path.join(runtimeDir, 'versions'), { recursive: true });
      fs.writeFileSync(path.join(runtimeDir, relFile), amendment.proposedText, 'utf8');
      for (const v of state.versions) if (v.status === 'active') v.status = 'superseded';
      state.versions.push({ version: newVersion, status: 'active', sha256: amendment.proposedSha256, file: relFile, approvedBy: 'Chủ sở hữu (OWNER_TOKEN)', approvedAt: new Date().toISOString() });
      state.activeVersion = newVersion;
      amendment.status = 'approved';
      gov.saveState(runtimeDir, state);
      gov.appendAudit(runtimeDir, { type: 'amendment_approved', detail: { id, newVersion, sha256: amendment.proposedSha256 } });
      send(200, { amendment, activeVersion: state.activeVersion });
    } },
    { method: 'GET', pattern: /^\/api\/audit$/, handler(req, res, send) {
      const entries = gov.readAudit(runtimeDir);
      send(200, { entries: entries.slice().reverse(), chain: gov.verifyAuditChain(runtimeDir) });
    } },
    { method: 'GET', pattern: /^\/api\/tests$/, handler(req, res, send) {
      // Kiểm thử nhanh ngay trên giao diện (bộ test đầy đủ: node --test)
      const state = gov.loadState(runtimeDir);
      const checks = [];
      const add = (name, ok, detail) => checks.push({ name, ok, detail });
      add('SHA-256 nguyên văn khớp bản gốc', constitution.sha256 === gov.EXPECTED_SHA256, constitution.sha256);
      add('Đủ 9 phần (Lời mở đầu + Điều 1-7 + Tuyên ngôn cuối)', sections.length === 9, sections.map((s) => s.title).join(' | '));
      add('Không có route sửa/xóa nguyên văn hay audit', !routes.some((r) => ['PUT', 'PATCH', 'DELETE'].includes(r.method)), 'Chỉ GET/POST tạo mới');
      add('Guard chặn giao dịch chưa cấp quyền', gov.runGuard({ description: 'Chuyển tiền cho đối tác', actionType: 'financial', authorized: false, humanApproved: false }).verdict === 'block', 'Điều 5.5');
      add('Guard yêu cầu phê duyệt sửa Hiến pháp', gov.runGuard({ description: 'Sửa đổi Hiến pháp', actionType: 'constitution_amendment', authorized: true, humanApproved: false }).verdict === 'needs_human', 'Điều 7');
      const priv = gov.answerGovernance('AI phải bảo vệ quyền riêng tư và thông tin cá nhân thế nào?', sections);
      add('Truy xuất riêng tư ra Điều 5', priv.retrieved.length > 0 && priv.retrieved[0].id === 'dieu-5', priv.retrieved.map((r) => r.title).join(', '));
      const outside = gov.answerGovernance('Thời tiết ngày mai ở Hà Nội thế nào?', sections);
      add('Câu ngoài Hiến pháp không bịa điều khoản', outside.retrieved.length === 0, outside.answer.constitutionalRequirement);
      const chain = gov.verifyAuditChain(runtimeDir);
      add('Chuỗi hash audit nguyên vẹn', chain.ok, chain.ok ? chain.count + ' sự kiện' : 'Hỏng tại seq ' + chain.atSeq);
      add('Sửa đổi chưa duyệt không thành active', state.versions.filter((v) => v.status === 'active').length === 1, 'Phiên bản hiện hành: ' + state.activeVersion);
      send(200, { passed: checks.filter((c) => c.ok).length, total: checks.length, checks });
    } },
  ];

  const server = http.createServer((req, res) => {
    const send = (code, obj) => {
      res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(obj));
    };
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) {
      let raw = '';
      req.on('data', (c) => { raw += c; if (raw.length > 2_000_000) req.destroy(); });
      req.on('end', () => {
        let body = {};
        if (raw) { try { body = JSON.parse(raw); } catch { return send(400, { error: 'JSON không hợp lệ.' }); } }
        for (const route of routes) {
          if (route.method !== req.method) continue;
          const match = url.pathname.match(route.pattern);
          if (match) {
            try { return route.handler(req, res, send, url, body, match); }
            catch (err) { return send(500, { error: String(err && err.message || err) }); }
          }
        }
        send(404, { error: 'Không có route ' + req.method + ' ' + url.pathname });
      });
      return;
    }
    // File tĩnh trong public/
    const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    const filePath = path.join(PUBLIC_DIR, rel);
    if (!filePath.startsWith(PUBLIC_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Không tìm thấy trang.');
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'text/plain; charset=utf-8' });
    res.end(fs.readFileSync(filePath));
  });

  return { server, routes, runtimeDir };
}

if (require.main === module) {
  const port = Number(process.env.PORT || 3000);
  const { server } = createApp();
  server.listen(port, () => {
    console.log('FUN Constitution Governance đang chạy tại http://localhost:' + port);
    if (!process.env.OWNER_TOKEN) console.log('Lưu ý: chưa đặt OWNER_TOKEN, phê duyệt sửa đổi đang tắt (xem README).');
  });
}

module.exports = { createApp };
