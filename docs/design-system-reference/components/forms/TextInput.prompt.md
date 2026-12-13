Однострочное поле: text, email, password (с показом), number, date, search; с иконкой, подсказкой и ошибкой.

```jsx
<TextInput label="Электронная почта" type="email" required placeholder="name@ttl.tj" />
<TextInput label="Пароль" type="password" error="Неверный пароль. Осталось 2 попытки." />
```

**Статус:** существует — нормализовать. Высота 44 px (вход — 52 px), радиус 12 px, шрифт 15 px (вход — 16 px).

- Состояния: default, hover (рамка --color-primary-soft), focus (рамка primary + контур 3/3), error (рамка --color-danger, фон --color-surface-danger-faint), disabled/readonly (фон --color-muted).
- Дата: отображение ДД.ММ.ГГГГ; машинное значение — ISO.
- Запреты: placeholder вместо label; очистка значения при ошибке сервера.
