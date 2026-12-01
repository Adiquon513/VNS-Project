/* Portfolio — footer year only. Nothing here hides content. */
(function () {
  const year = document.getElementById('year');
  if (year) year.textContent = new Date().getFullYear();
})();
