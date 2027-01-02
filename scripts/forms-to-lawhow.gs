// Google Apps Script（貼到 https://script.google.com 執行 exportQuizzes）
// 把雲端硬碟裡標題含「測驗」的 Google 表單測驗，轉成一個 LawHow 可匯入的 JSON 檔。只讀取表單，不修改。
const TITLE_KEYWORD = '測驗';
const OUTPUT_NAME = 'LawHow-測驗.json';

function exportQuizzes() {
  const quizzes = [];
  const files = DriveApp.getFilesByType(MimeType.GOOGLE_FORMS);
  while (files.hasNext()) {
    const file = files.next();
    if (!file.getName().includes(TITLE_KEYWORD)) continue;
    const form = FormApp.openById(file.getId());
    if (!form.isQuiz()) continue;
    quizzes.push({ title: form.getTitle() || file.getName(), questions: form.getItems().map(readQuestion).filter(Boolean) });
  }
  const out = DriveApp.createFile(OUTPUT_NAME, JSON.stringify({ quizzes }), 'application/json');
  console.log(quizzes.map((q) => `${q.title}：${q.questions.length} 題`).join('\n'));
  console.log(`共 ${quizzes.length} 份，下載：${out.getUrl()}`);
}

function readQuestion(item) {
  const multi = item.getType() === FormApp.ItemType.CHECKBOX;
  if (!multi && item.getType() !== FormApp.ItemType.MULTIPLE_CHOICE) return null;
  const q = multi ? item.asCheckboxItem() : item.asMultipleChoiceItem();
  const choices = q.getChoices();
  // NotebookLM 的「錯誤答案回饋」包含各選項的理由與正確答案的理由，比「正確答案回饋」完整
  const feedback = q.getFeedbackForIncorrect() || q.getFeedbackForCorrect();
  return {
    question: q.getTitle(),
    multi,
    options: choices.map((c) => c.getValue()),
    answer: choices.filter((c) => c.isCorrectAnswer()).map((c) => c.getValue()),
    explanation: feedback ? feedback.getText() : '',
  };
}
