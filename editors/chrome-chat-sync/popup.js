const status = document.getElementById('status')
for (const button of document.querySelectorAll('button[data-sync]')) {
  button.addEventListener('click', () => chrome.runtime.sendMessage({ sync: button.dataset.sync }))
}
chrome.runtime.onMessage.addListener((message) => {
  if (message.status) status.textContent = message.status
})
