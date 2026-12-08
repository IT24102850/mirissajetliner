const menu = document.getElementById('menuSheet');
const openButton = document.getElementById('menuOpen');
const closeButton = document.getElementById('menuClose');

if (menu && openButton && closeButton) {
  const setOpen = (open) => {
    menu.hidden = !open;
    openButton.setAttribute('aria-expanded', String(open));
    document.body.classList.toggle('menu-open', open);
    (open ? closeButton : openButton).focus();
  };

  openButton.addEventListener('click', () => setOpen(true));
  closeButton.addEventListener('click', () => setOpen(false));
  menu.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') setOpen(false);
  });
  menu.addEventListener('click', (event) => {
    if (event.target.closest('a')) setOpen(false);
  });
}
