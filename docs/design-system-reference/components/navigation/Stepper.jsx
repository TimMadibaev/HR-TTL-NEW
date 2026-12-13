import React from 'react';

export function Stepper({ steps, current = 0, onStep, orientation = 'horizontal' }) {
  return (
    <ol className={'ttl-stepper ttl-stepper--' + orientation} aria-label="Шаги">
      {steps.map((s, i) => {
        const st = s.error ? 'error' : i < current ? 'done' : i === current ? 'current' : 'todo';
        const icon = st === 'done' ? 'fa-solid fa-check' : st === 'error' ? 'fa-solid fa-exclamation' : null;
        const clickable = onStep && i < current;
        const Inner = (
          <>
            <span className="ttl-stepper__dot">{icon ? <i className={icon} aria-hidden="true"></i> : i + 1}</span>
            <span className="ttl-stepper__text">
              <span className="ttl-stepper__label">{s.label}</span>
              {s.hint ? <span className="ttl-stepper__hint">{s.hint}</span> : null}
            </span>
          </>
        );
        return (
          <li key={i} className={'ttl-stepper__item is-' + st} aria-current={st === 'current' ? 'step' : undefined}>
            {clickable ? <button type="button" className="ttl-stepper__btn" onClick={() => onStep(i)}>{Inner}</button> : <div className="ttl-stepper__btn">{Inner}</div>}
          </li>
        );
      })}
    </ol>
  );
}
