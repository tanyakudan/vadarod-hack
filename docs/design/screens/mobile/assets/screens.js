//маленький помощник макетов телефона: тема из адреса, разговор прокручен к концу, длинный экран целиком
(function () {
  const params = new URLSearchParams(location.search);
  //?theme=dark или ?theme=light, иначе тема по системе. Так снимки снимаются в обеих темах с одной страницы
  const theme = params.get('theme');
  if (theme === 'dark' || theme === 'light') document.documentElement.dataset.theme = theme;
  //?full=1 раскрывает прокрутку в одну ленту: так галерея показывает длинный экран целиком
  if (params.get('full') === '1') document.documentElement.classList.add('full');

  function place() {
    document.querySelectorAll('.scroll, .sheet-body').forEach((box) => {
      //экран может попросить показать нужный блок сверху, иначе разговор стоит в конце, как в мессенджере
      const target = box.dataset.scrollTo && document.getElementById(box.dataset.scrollTo);
      if (target) {
        box.scrollTop += target.getBoundingClientRect().top - box.getBoundingClientRect().top - 8;
      } else if (box.classList.contains('to-end')) {
        box.scrollTop = box.scrollHeight;
      }
    });
  }

  //шрифт грузится не сразу, поэтому меряем после загрузки шрифтов, иначе прокрутка съедет
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(place);
  window.addEventListener('load', place);
})();
