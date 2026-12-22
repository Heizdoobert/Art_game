// Script thường, chạy trong <head> trước lần vẽ đầu, nên không nháy. CSP cấm script inline.
(() => {
  const ids = ['a', 'b', 'c'];
  let id = new URLSearchParams(location.search).get('theme');
  if (!ids.includes(id)) id = ids[Math.floor(Math.random() * ids.length)];
  document.documentElement.dataset.theme = id;
  // Chỉ document.write mới chặn vẽ chắc chắn trên mọi trình duyệt.
  document.write(`<link rel="stylesheet" href="/themes/${id}.css">`);
})();
