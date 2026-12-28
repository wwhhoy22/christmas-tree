/* Beijing time (UTC+8) clock, independent of the device's own time zone. */
(function () {
  var dateEl = document.getElementById('clock-date');
  var timeEl = document.getElementById('clock-time');
  if (!dateEl || !timeEl) return;

  var WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  function pad(n) {
    return n < 10 ? '0' + n : '' + n;
  }

  function update() {
    var bj = new Date(Date.now() + 8 * 60 * 60 * 1000);
    dateEl.textContent =
      bj.getUTCFullYear() + '.' + pad(bj.getUTCMonth() + 1) + '.' + pad(bj.getUTCDate()) +
      ' ' + WEEKDAYS[bj.getUTCDay()];
    timeEl.textContent =
      pad(bj.getUTCHours()) + ':' + pad(bj.getUTCMinutes()) + ':' + pad(bj.getUTCSeconds());
  }

  function tick() {
    update();
    setTimeout(tick, 1000 - (Date.now() % 1000) + 20);
  }

  tick();
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) update();
  });
})();
