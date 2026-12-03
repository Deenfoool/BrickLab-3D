// Localized starter FAQ. No ticket is created until the visitor sends a message.
const topics={
 editor:[
 ['Почему детали не соединяются?','Проверь совместимость точек крепления и ориентацию детали. Если проблема повторяется, укажи артикулы обеих деталей и приложи скриншот.','Why do parts not connect?','Check compatible connection points and part orientation. If the problem persists, send both part IDs and a screenshot.'],
 ['Как сохранить сборку?','Сохрани проект в редакторе. Для облачного хранения войди в аккаунт. Локальную копию можно экспортировать через меню проекта.','How do I save a build?','Save the project in the editor. Sign in for cloud storage or export a local copy from the project menu.'],
 ['Как найти деталь?','Воспользуйся поиском по названию или артикулу в библиотеке деталей.','How do I find a part?','Search the parts library by name or part ID.'],
 ['Почему не работает кинематика?','Проверь соединения деталей и настройки механизма. Если ошибка сохраняется, отправь описание и файл сборки через поддержку.','Why does my mechanism not move?','Check connections and mechanism settings. If the issue persists, send a description and your build file to support.'],
 ['Почему редактор тормозит?','Закрой лишние вкладки и попробуй открыть меньшую сборку. Если это не помогает, укажи браузер и размер сборки.','Why is the editor slow?','Close unused tabs and try a smaller build. If that does not help, include your browser and build size.']
 ],
 account:[
 ['Я забыл пароль','Воспользуйся восстановлением пароля на странице входа. Никому не передавай код восстановления.','I forgot my password','Use password recovery on the sign-in page. Never share your recovery code.'],
 ['Не приходит письмо подтверждения','Проверь адрес почты и папку «Спам». Если письма нет, напиши в поддержку.','The verification email did not arrive','Check your email address and spam folder. Contact support if it still has not arrived.'],
 ['Как привязать Telegram?','Открой настройки мастерской и следуй инструкции привязки Telegram.','How do I link Telegram?','Open your workshop settings and follow the Telegram linking instructions.'],
 ['Как удалить аккаунт?','Обратись в поддержку с запросом на удаление аккаунта.','How do I delete my account?','Contact support to request account deletion.']
 ],
 payment:[
 ['Что входит в BrickLab Plus?','Актуальные возможности и условия указаны на странице тарифа BrickLab Plus.','What is included in BrickLab Plus?','See the BrickLab Plus page for current features and terms.'],
 ['Оплата прошла, но Plus не активирован','Обнови страницу и проверь аккаунт, в котором оформлялась покупка. Если Plus не появился, напиши номер заказа в поддержку. Не отправляй данные карты.','I paid but Plus is not active','Refresh and check the account used for the purchase. If Plus is still missing, contact support with the order number. Do not send card details.'],
 ['Как запросить возврат?','Обратись в поддержку, указав номер заказа и причину обращения.','How do I request a refund?','Contact support with the order number and reason for your request.']
 ],
 other:[
 ['Как предложить новую функцию?','Опиши идею и то, какую задачу она поможет решить. Отправь предложение через поддержку.','How do I suggest a feature?','Describe the idea and the problem it would solve, then send it through support.'],
 ['Как сообщить об ошибке?','Укажи раздел сайта, шаги воспроизведения, ожидаемый результат и приложи скриншот, если возможно.','How do I report a bug?','Include the page, steps to reproduce, expected result and a screenshot if possible.']
 ]
}
export function supportFaq(category,language='ru'){
 const en=language==='en'
 return (Object.hasOwn(topics,category)?topics[category]:[]).map(([q,a,eq,ea])=>({question:en?eq:q,answer:en?ea:a}))
}
export function supportGreeting(language='ru'){
 return language==='en'
 ? 'Hello! I am the BrickLab automatic assistant. Please describe what happened and what you were trying to do. After sending your message, you can attach a screenshot or build file (up to 2 MB). A support operator will review your request. Please do not include passwords, access codes or payment data.'
 : 'Привет! Я автоматический помощник BrickLab. Опиши, пожалуйста, что произошло и что ты пытался сделать. После отправки сообщения можно приложить скриншот или файл сборки (до 2 МБ). Оператор поддержки рассмотрит обращение. Не присылай пароли, коды доступа или платёжные данные.'
}
