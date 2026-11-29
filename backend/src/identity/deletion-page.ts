import type {FastifyInstance} from 'fastify';

// A same-origin form with no cookies, third-party scripts or persistent browser storage.
export function deletionPage(app: FastifyInstance) {
  app.get('/account/delete', {schema: {hide: true}}, async (_request, reply) => {
    reply.header('content-security-policy', "default-src 'none'; script-src 'self'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'");
    return reply.type('text/html; charset=utf-8').send(`<!doctype html>
<html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Удаление аккаунта KraPiva</title><main><h1>Удаление аккаунта KraPiva</h1>
<p>Запрос закроет доступ на всех устройствах. После установленного срока сервер удалит профиль, фотографии, чекины, связи, питомца, инвентарь и баланс. Подборки и черновики на отключённом телефоне можно удалить в системных настройках приложения.</p>
<form method="post"><p><label>Почта аккаунта <input name="email" type="email" required autocomplete="username"></label></p>
<p><label>Текущий пароль <input name="password" type="password" required autocomplete="current-password"></label></p>
<p><label><input type="checkbox" required name="confirmation"> Подтверждаю удаление аккаунта и данных</label></p>
<button type="submit">Запросить удаление</button></form><p role="status"></p><noscript>Для отправки формы включите JavaScript.</noscript></main>
<script src="/account/delete.js" defer></script></html>`);
  });
  app.get('/account/delete.js', {schema: {hide:true}}, async (_request, reply) => reply.type('application/javascript').send(`
const form = document.querySelector('form');
const status = document.querySelector('[role=status]');
form.onsubmit = async event => {
  event.preventDefault();
  form.querySelector('button').disabled = true;
  try {
    const res = await fetch('/v1/auth/deletion-request', {method:'POST', credentials:'omit', headers:{'content-type':'application/json'},
      body:JSON.stringify({email:form.elements.email.value,password:form.elements.password.value,confirmed:form.elements.confirmation.checked})});
    const data = await res.json();
    status.textContent = res.ok ? data.message + ' Дата удаления: ' + new Date(data.eraseAfter).toLocaleDateString('ru-RU') : data.error.message;
    if (res.ok) form.remove();
  } catch {status.textContent = 'Связь прервана. Получение запроса не подтверждено.';}
  finally {form.elements.password.value = '';form.querySelector('button').disabled = false;}
};`));
}
