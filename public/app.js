'use strict';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
async function api(path, options = {}) {
  const res = await fetch(path, { headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }, ...options });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || ('Lỗi ' + res.status));
  return data;
}

document.querySelectorAll('#tabs button').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('active', b === btn));
    document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('active', p.id === 'tab-' + btn.dataset.tab));
  });
});

async function loadOverview() {
  const o = await api('/api/overview');
  $('overview').innerHTML =
    `Phiên bản hiện hành: <b>${esc(o.activeVersion)}</b> · ${o.sectionCount} phần · ` +
    `SHA-256 nguyên văn v1.0: <span class="mono">${esc(o.sha256)}</span> ` +
    (o.hashMatches ? '<span class="pass">(khớp bản gốc)</span>' : '<span class="fail">(KHÔNG khớp bản gốc)</span>') +
    `<br>Đề xuất chờ duyệt: ${o.pendingAmendments} · Sự kiện kiểm toán: ${o.auditEvents} · ` +
    `Phê duyệt OWNER_TOKEN: ${o.ownerApprovalConfigured ? 'đã cấu hình' : 'chưa đặt (đang tắt)'}`;
  $('limitsNote').textContent = o.limitsNote;
  const sel = $('versionSelect');
  sel.innerHTML = o.versions.map((v) => `<option value="${esc(v.version)}" ${v.version === o.activeVersion ? 'selected' : ''}>v${esc(v.version)} (${esc(v.status)})</option>`).join('');
  await loadDocument();
}
async function loadDocument() {
  const d = await api('/api/document?version=' + encodeURIComponent($('versionSelect').value || '1.0'));
  $('fullText').textContent = d.text;
  $('docHash').textContent = 'SHA-256: ' + d.sha256;
}
$('versionSelect').addEventListener('change', loadDocument);

async function loadArticles() {
  const d = await api('/api/articles');
  $('articles').innerHTML = d.articles.map((a) =>
    `<details><summary>${esc(a.title)}</summary><div class="doc">${esc(a.text)}</div></details>`).join('');
}

$('askBtn').addEventListener('click', async () => {
  const box = $('askResult'); box.innerHTML = 'Đang truy xuất điều khoản…';
  try {
    const r = await api('/api/ask', { method: 'POST', body: JSON.stringify({ question: $('askInput').value }) });
    const quotes = r.retrieved.map((a) =>
      `<div class="card"><b>${esc(a.title)}</b>${a.quotes.map((q) => `<blockquote>${esc(q)}</blockquote>`).join('')}</div>`).join('');
    const labels = [
      ['Yêu cầu hiến pháp', r.answer.constitutionalRequirement],
      ['Niềm tin tâm linh', r.answer.spiritualBelief],
      ['Sự thật đã kiểm chứng', r.answer.verifiedFact],
      ['Diễn giải cá nhân', r.answer.personalInterpretation],
      ['Giả định chưa kiểm chứng', r.answer.unverifiedAssumption],
    ];
    box.innerHTML = (quotes || '<div class="card">Không tìm thấy điều khoản liên quan trong nguyên văn.</div>') +
      labels.map(([k, v]) => `<div class="card"><b>${k}:</b> ${esc(v)}</div>`).join('');
  } catch (e) { box.innerHTML = '<div class="card fail">' + esc(e.message) + '</div>'; }
});

$('guardBtn').addEventListener('click', async () => {
  const box = $('guardResult'); box.innerHTML = 'Đang kiểm tra…';
  try {
    const r = await api('/api/guard', { method: 'POST', body: JSON.stringify({
      description: $('guardDesc').value, actionType: $('guardType').value,
      authorized: $('guardAuthorized').checked, humanApproved: $('guardApproved').checked,
    }) });
    box.innerHTML = `<div class="card"><div class="verdict ${r.verdict}">${esc(r.verdictLabel)}</div>` +
      r.reasons.map((x) => `<p><b>${esc(x.article)}:</b> ${esc(x.text)}</p>`).join('') + '</div>';
  } catch (e) { box.innerHTML = '<div class="card fail">' + esc(e.message) + '</div>'; }
});

async function loadAmendments() {
  const d = await api('/api/amendments');
  $('amdList').innerHTML = d.amendments.length ? d.amendments.slice().reverse().map((a) =>
    `<div class="card"><b>${esc(a.id)}</b> · trạng thái: <b>${esc(a.status)}</b>` +
    (a.proposedVersion ? ` · phiên bản đề xuất ${esc(a.proposedVersion)}` : '') +
    `<br>Lý do: ${esc(a.reason)}<br><small>SHA-256 đề xuất: <span class="mono">${esc(a.proposedSha256)}</span></small>` +
    (a.status === 'pending'
      ? `<br><button class="primary" data-approve="${esc(a.id)}">Phê duyệt (chủ sở hữu)</button>
         <button class="primary" data-reject="${esc(a.id)}">Từ chối</button>` : '') +
    '</div>').join('')
    : '<div class="card">Chưa có đề xuất sửa đổi nào.</div>';
  document.querySelectorAll('[data-approve],[data-reject]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.approve || btn.dataset.reject;
      const action = btn.dataset.approve ? 'approve' : 'reject';
      try {
        const r = await api(`/api/amendments/${encodeURIComponent(id)}/${action}`, {
          method: 'POST', headers: { 'x-owner-token': $('ownerToken').value }, body: '{}',
        });
        alert('Đã xử lý. Phiên bản hiện hành: ' + r.activeVersion);
        await loadOverview(); await loadArticles(); await loadAmendments();
      } catch (e) { alert(e.message); }
    });
  });
}
$('amdBtn').addEventListener('click', async () => {
  try {
    await api('/api/amendments', { method: 'POST', body: JSON.stringify({
      proposedVersion: $('amdVersion').value, reason: $('amdReason').value, proposedText: $('amdText').value,
    }) });
    await loadAmendments(); await loadOverview();
  } catch (e) { alert(e.message); }
});

$('auditBtn').addEventListener('click', async () => {
  const box = $('auditResult'); box.innerHTML = 'Đang tải…';
  try {
    const d = await api('/api/audit');
    box.innerHTML = `<div class="card">Chuỗi hash: ${d.chain.ok
      ? '<span class="pass">nguyên vẹn</span> (' + d.chain.count + ' sự kiện)'
      : '<span class="fail">hỏng tại seq ' + d.chain.atSeq + '</span>'}</div>` +
      d.entries.map((e) => `<div class="card"><b>#${e.seq} · ${esc(e.type)}</b> <small>${esc(e.at)}</small>` +
        `<br><span class="mono">${esc(JSON.stringify(e.detail))}</span>` +
        `<br><small>hash <span class="mono">${esc(e.hash)}</span><br>prev <span class="mono">${esc(e.prevHash)}</span></small></div>`).join('');
  } catch (e) { box.innerHTML = '<div class="card fail">' + esc(e.message) + '</div>'; }
});

$('testsBtn').addEventListener('click', async () => {
  const box = $('testsResult'); box.innerHTML = 'Đang chạy kiểm thử…';
  try {
    const d = await api('/api/tests');
    box.innerHTML = `<div class="card"><b>Kết quả: ${d.passed}/${d.total} đạt</b></div>` +
      d.checks.map((c) => `<div class="card"><span class="${c.ok ? 'pass' : 'fail'}">${c.ok ? 'ĐẠT' : 'LỖI'}</span> ${esc(c.name)}<br><small>${esc(c.detail)}</small></div>`).join('');
  } catch (e) { box.innerHTML = '<div class="card fail">' + esc(e.message) + '</div>'; }
});

loadOverview().catch((e) => { $('overview').textContent = e.message; });
loadArticles().catch((e) => { $('articles').textContent = e.message; });
loadAmendments().catch(() => {});
