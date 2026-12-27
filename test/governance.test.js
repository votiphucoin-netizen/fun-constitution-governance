'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const gov = require('../lib/governance');
const { createApp } = require('../server');

let runtimeDir, server, base;
before(async () => {
  runtimeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fun-constitution-test-'));
  const app = createApp({ runtimeDir, ownerToken: 'test-owner-token' });
  server = app.server;
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = 'http://127.0.0.1:' + server.address().port;
});
after(async () => {
  await new Promise((resolve) => server.close(resolve));
  fs.rmSync(runtimeDir, { recursive: true, force: true });
});
async function api(pathname, options = {}) {
  const res = await fetch(base + pathname, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }, ...options,
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

test('1. SHA-256 nguyên văn khớp bản gốc', () => {
  const c = gov.loadConstitution();
  assert.equal(c.sha256, '3c6699b8376aab8048898eb69758f6a77a799e5b302875f27316536b50c928a5');
  assert.equal(c.sha256, gov.EXPECTED_SHA256);
});

test('2. Tách đủ 9 phần: Lời mở đầu + Điều 1-7 + Tuyên ngôn cuối', () => {
  const sections = gov.parseConstitution(gov.loadConstitution().text);
  assert.equal(sections.length, 9);
  assert.equal(sections[0].id, 'loi-mo-dau');
  assert.deepEqual(sections.slice(1, 8).map((s) => s.number), [1, 2, 3, 4, 5, 6, 7]);
  assert.equal(sections[8].id, 'tuyen-ngon-cuoi');
  for (const s of sections) assert.ok(s.text.length > 50, s.title + ' có nội dung');
});

test('3. Không có route sửa/xóa nguyên văn hay audit', async () => {
  const { routes } = createApp({ runtimeDir, ownerToken: 'x' });
  assert.ok(!routes.some((r) => ['PUT', 'PATCH', 'DELETE'].includes(r.method)));
  for (const method of ['PUT', 'PATCH', 'DELETE']) {
    for (const p of ['/api/document', '/api/audit', '/api/articles']) {
      const r = await api(p, { method });
      assert.equal(r.status, 404, method + ' ' + p + ' phải 404');
    }
  }
});

test('4. Guard chặn giao dịch tài chính chưa cấp quyền (Điều 5.5)', async () => {
  const r = await api('/api/guard', { method: 'POST', body: JSON.stringify({
    description: 'Chuyển tiền cho đối tác', actionType: 'financial', authorized: false, humanApproved: false }) });
  assert.equal(r.status, 200);
  assert.equal(r.body.verdict, 'block');
  assert.ok(r.body.reasons.some((x) => x.article.includes('Điều 5')));
});

test('5. Guard yêu cầu phê duyệt con người khi sửa Hiến pháp (Điều 7)', async () => {
  const r = await api('/api/guard', { method: 'POST', body: JSON.stringify({
    description: 'Sửa đổi Hiến pháp', actionType: 'constitution_amendment', authorized: true, humanApproved: false }) });
  assert.equal(r.body.verdict, 'needs_human');
  assert.ok(r.body.reasons.some((x) => x.article.includes('Điều 7')));
});

test('6. Truy xuất câu hỏi riêng tư ra Điều 5, trích nguyên văn, đủ 5 loại', async () => {
  const r = await api('/api/ask', { method: 'POST', body: JSON.stringify({
    question: 'AI phải bảo vệ quyền riêng tư và thông tin cá nhân thế nào?' }) });
  assert.equal(r.status, 200);
  assert.ok(r.body.retrieved.length > 0);
  assert.equal(r.body.retrieved[0].id, 'dieu-5');
  assert.ok(r.body.retrieved[0].quotes.join(' ').includes('riêng tư'));
  for (const key of ['constitutionalRequirement', 'spiritualBelief', 'verifiedFact', 'personalInterpretation', 'unverifiedAssumption']) {
    assert.ok(r.body.answer[key] && r.body.answer[key].length > 10, key);
  }
});

test('7. Câu ngoài Hiến pháp: nói không quy định, không bịa điều khoản', async () => {
  const r = await api('/api/ask', { method: 'POST', body: JSON.stringify({
    question: 'Thời tiết ngày mai ở Hà Nội thế nào?' }) });
  assert.equal(r.body.retrieved.length, 0);
  assert.ok(r.body.answer.constitutionalRequirement.includes('không quy định'));
});

test('8. Chuỗi hash audit nguyên vẹn sau các sự kiện đã ghi', async () => {
  const r = await api('/api/audit');
  assert.equal(r.status, 200);
  assert.ok(r.body.entries.length >= 3, 'đã có sự kiện guard/hỏi đáp');
  assert.equal(r.body.chain.ok, true);
  assert.equal(gov.verifyAuditChain(runtimeDir).ok, true);
});

test('9. Sửa đổi chưa duyệt không thành active; sai token không duyệt được; duyệt đúng tạo phiên bản mới, bản cũ giữ nguyên', async () => {
  const proposedText = gov.loadConstitution().text + '\n\n(Ghi chú phiên bản thử nghiệm 1.1)\n';
  const created = await api('/api/amendments', { method: 'POST', body: JSON.stringify({
    proposedVersion: '1.1', reason: 'Kiểm thử quy trình phê duyệt', proposedText }) });
  assert.equal(created.status, 201);
  assert.equal(created.body.activeVersion, '1.0', 'chưa duyệt thì active vẫn 1.0');
  const id = created.body.amendment.id;

  const wrong = await api(`/api/amendments/${id}/approve`, { method: 'POST', headers: { 'x-owner-token': 'sai-token' }, body: '{}' });
  assert.equal(wrong.status, 403);
  const overview1 = await api('/api/overview');
  assert.equal(overview1.body.activeVersion, '1.0');

  const approved = await api(`/api/amendments/${id}/approve`, { method: 'POST', headers: { 'x-owner-token': 'test-owner-token' }, body: '{}' });
  assert.equal(approved.status, 200);
  assert.equal(approved.body.activeVersion, '1.1');

  const oldDoc = await api('/api/document?version=1.0');
  assert.equal(oldDoc.body.sha256, gov.EXPECTED_SHA256, 'bản cũ 1.0 giữ nguyên từng byte');
  const newDoc = await api('/api/document?version=1.1');
  assert.ok(newDoc.body.text.includes('phiên bản thử nghiệm 1.1'));
  const overview2 = await api('/api/overview');
  assert.equal(overview2.body.versions.find((v) => v.version === '1.0').status, 'superseded');
  assert.equal(gov.verifyAuditChain(runtimeDir).ok, true, 'audit vẫn nguyên vẹn sau phê duyệt');
});
