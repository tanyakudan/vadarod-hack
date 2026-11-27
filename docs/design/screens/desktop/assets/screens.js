//маленький помощник макетов: тема из адреса, разговор Веры прокручен вниз, расчет суммы стоит у своей суммы
(function () {
  //?theme=dark или ?theme=light, иначе тема по системе. Так скриншоты снимаются в обеих темах с одной страницы
  const theme = new URLSearchParams(location.search).get('theme');
  if (theme === 'dark' || theme === 'light') document.documentElement.dataset.theme = theme;

  function place() {
    //разговор показываем с конца, как в настоящем чате: последнее сообщение у поля ввода
    document.querySelectorAll('.vera-thread').forEach((t) => {
      t.scrollTop = t.scrollHeight;
    });
    //раскрытый расчет встает под суммой, которая его открыла, и не вылезает за край панели
    document.querySelectorAll('.calc.pop[data-for]').forEach((pop) => {
      const amt = document.getElementById(pop.dataset.for);
      const box = pop.offsetParent;
      if (!amt || !box) return;
      const a = amt.getBoundingClientRect();
      const b = box.getBoundingClientRect();
      const left = Math.min(Math.max(a.left - b.left - 16, 8), b.width - pop.offsetWidth - 8);
      pop.style.left = left + 'px';
      //снизу не помещается в видимую часть разговора – раскрываем над суммой, как всплывающее меню у края окна
      const view = pop.closest('.vera-thread') || document.body;
      const roomBelow = view.getBoundingClientRect().bottom - a.bottom;
      const below = roomBelow > pop.offsetHeight + 16;
      pop.style.top = (below ? a.bottom - b.top + 8 : a.top - b.top - pop.offsetHeight - 8) + 'px';
    });
  }

  //шрифт грузится не сразу, поэтому меряем после загрузки шрифтов, иначе расчет съедет
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(place);
  window.addEventListener('load', place);
  window.addEventListener('resize', place);
})();
