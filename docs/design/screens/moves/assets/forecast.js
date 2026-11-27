//подсказка прогноза: наведение или стрелки показывают остаток обоих вариантов за день и разницу между ними.
//Данные лежат в data-points у графика, их кладет сборщик, поэтому подсказка не расходится с линиями
(function () {
  //копейки в «1 990,00 BYN» с неразрывными пробелами, как везде в банке
  const money = (k) => {
    const [int, frac] = Math.abs(k / 100).toFixed(2).split('.');
    return (k < 0 ? '−' : '') + int.replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ',' + frac + ' BYN';
  };

  function init(box) {
    const d = JSON.parse(box.dataset.points);
    const svg = box.querySelector('svg');
    const tip = box.querySelector('.tip');
    const line = svg.querySelector('.hover-line');
    const dotPlan = svg.querySelector('.hover-plan');
    const dotAll = svg.querySelector('.hover-all');
    const layer = svg.querySelector('.hover');
    let at = -1;

    function show(i) {
      at = Math.max(0, Math.min(d.days.length - 1, i));
      const x = d.x[at];
      line.setAttribute('x1', x);
      line.setAttribute('x2', x);
      dotPlan.setAttribute('cx', x);
      dotPlan.setAttribute('cy', d.y.plan[at]);
      dotAll.setAttribute('cx', x);
      dotAll.setAttribute('cy', d.y.all[at]);
      layer.classList.add('on');
      box.classList.add('is-hover');
      const diff = d.plan[at] - d.all[at];
      //нехватку называем словами: ниже нуля или ниже суммы, которую нужно оставить на налог
      const reserve = d.reserve[at] || 0;
      const short = d.all[at] < reserve ? `<span class="tip-warn">! Не хватит ${money(reserve - d.all[at])}${reserve ? ' на налог' : ''}</span>` : '';
      tip.innerHTML = `<b>${d.days[at]}</b>${d.notes[at] ? `<span class="tip-note">${d.notes[at]}</span>` : ''}
        <span class="tip-row"><i class="swatch" aria-hidden="true"></i>По плану<span>${money(d.plan[at])}</span></span>
        <span class="tip-row"><i class="swatch alt" aria-hidden="true"></i>Все сразу<span>${money(d.all[at])}</span></span>
        ${short}
        <span class="tip-diff">${diff ? 'По плану больше на ' + money(diff) : 'В обоих вариантах одинаково'}</span>`;
      tip.hidden = false;
      //подсказка встает справа от линии, у правого края – слева, и не выходит за график
      const scale = svg.getBoundingClientRect().width / d.vb;
      const px = x * scale;
      const w = tip.offsetWidth;
      tip.style.left = (px + 16 + w > box.clientWidth ? px - 16 - w : px + 16) + 'px';
      tip.style.top = '8px';
    }
    function hide() {
      layer.classList.remove('on');
      box.classList.remove('is-hover');
      tip.hidden = true;
    }

    svg.addEventListener('pointermove', (e) => {
      const r = svg.getBoundingClientRect();
      const vx = ((e.clientX - r.left) / r.width) * d.vb;
      let best = 0;
      d.x.forEach((x, i) => {
        if (Math.abs(x - vx) < Math.abs(d.x[best] - vx)) best = i;
      });
      show(best);
    });
    svg.addEventListener('pointerleave', hide);
    //с клавиатуры: фокус на графике показывает день налога, стрелки листают дни
    box.addEventListener('focus', () => show(at < 0 ? 1 : at));
    box.addEventListener('blur', hide);
    box.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        show(at + (e.key === 'ArrowRight' ? 1 : -1));
      }
      if (e.key === 'Escape') hide();
    });
  }

  document.querySelectorAll('.forecast[data-points]').forEach(init);
})();
