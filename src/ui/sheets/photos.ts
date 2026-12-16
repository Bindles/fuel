import { dayLabel, todayKey } from '../../lib/date';
import { escapeHtml } from '../../lib/format';
import {
  MAX_PHOTO_EDGE,
  deleteProgressPhoto,
  isPhotoDate,
  listProgressPhotos,
  photoSizeLabel,
  saveProgressPhoto,
  type ProgressPhoto,
} from '../../lib/photos';
import { confirmSheet, icon, must, openSheet, toast } from '../dom';

function errorText(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : 'Could not save the photo. Try again.';
}

/** A full-size look at one stored photo, without loading or uploading a second copy. */
function openPhotoViewer(photo: ProgressPhoto, url: string): void {
  const { panel } = openSheet({ label: 'Progress photo', className: 'sheet--photo-view' });
  const note = photo.note
    ? `<p class="photo-view__note">${escapeHtml(photo.note)}</p>`
    : '';
  panel.innerHTML = `
    <header class="sheet__head">
      <div class="sheet__headtext">
        <h2 class="sheet__title">${escapeHtml(dayLabel(photo.date))}</h2>
        <p class="sheet__sub">${photo.width} × ${photo.height} · ${escapeHtml(photoSizeLabel(photo.bytes))}</p>
      </div>
      <button class="iconbtn" type="button" data-close aria-label="Close">${icon('close')}</button>
    </header>
    <div class="sheet__body">
      <img class="photo-view__img" src="${url}" width="${photo.width}" height="${photo.height}" alt="Progress photo from ${escapeHtml(dayLabel(photo.date))}" decoding="async" />
      ${note}
      <p class="fine fine--dim">Stored only in this browser. Not in your JSON or automatic backup.</p>
    </div>`;
}

function cardMarkup(photo: ProgressPhoto): string {
  const note = photo.note
    ? `<p class="photo-card__note">${escapeHtml(photo.note)}</p>`
    : '';
  // The attribute size is a CSS-free fallback; the stylesheet makes it fluid.
  const thumbWidth = 240;
  const thumbHeight =
    photo.width > 0 ? Math.max(1, Math.round((photo.height / photo.width) * thumbWidth)) : thumbWidth;
  return `
    <article class="photo-card">
      <button class="photo-card__view" type="button" data-view="${escapeHtml(photo.id)}" aria-label="View progress photo from ${escapeHtml(dayLabel(photo.date))}">
        <img class="photo-card__img" data-photo="${escapeHtml(photo.id)}" width="${thumbWidth}" height="${thumbHeight}" alt="Progress photo from ${escapeHtml(dayLabel(photo.date))}" loading="lazy" decoding="async" />
      </button>
      <div class="photo-card__body">
        <div class="photo-card__top">
          <span class="photo-card__date">${escapeHtml(dayLabel(photo.date))}</span>
          <button class="iconbtn iconbtn--danger iconbtn--sm" type="button" data-delete="${escapeHtml(photo.id)}" aria-label="Delete photo from ${escapeHtml(dayLabel(photo.date))}">${icon('close', 16)}</button>
        </div>
        <span class="photo-card__meta">${photo.width} × ${photo.height} · ${escapeHtml(photoSizeLabel(photo.bytes))}</span>
        ${note}
      </div>
    </article>`;
}

/** Local-only progress photos: no account, no upload, no backup copy. */
export function openPhotosSheet(): void {
  const today = todayKey();
  let closed = false;
  let renderToken = 0;
  const urls = new Map<string, string>();

  const { panel } = openSheet({
    label: 'Progress photos',
    className: 'sheet--photos',
    onClose: () => {
      closed = true;
      renderToken++;
      revokeUrls();
    },
  });

  function revokeUrls(): void {
    for (const url of urls.values()) URL.revokeObjectURL(url);
    urls.clear();
  }

  panel.innerHTML = `
    <header class="sheet__head">
      <div class="sheet__headtext">
        <h2 class="sheet__title">Progress photos</h2>
        <p class="sheet__sub">Stored only in this browser. Photos are not in your JSON backup or automatic backup folder.</p>
      </div>
      <button class="iconbtn" type="button" data-close aria-label="Close">${icon('close')}</button>
    </header>
    <div class="sheet__body">
      <form class="photo-form" id="photo-form">
        <label class="field">
          <span class="field__label">Photo</span>
          <input class="field__input" id="photo-file" type="file" accept="image/jpeg,image/png,image/webp" required />
        </label>
        <div class="pf__grid pf__grid--tight">
          <label class="field">
            <span class="field__label">Date</span>
            <input class="field__input" id="photo-date" type="date" value="${today}" max="${today}" required />
          </label>
          <label class="field">
            <span class="field__label">Note (optional)</span>
            <input class="field__input" id="photo-note" type="text" maxlength="200" placeholder="Front, relaxed" autocomplete="off" />
          </label>
        </div>
        <p class="fine fine--dim">JPEG, PNG or WebP up to 15 MB. Fuel shrinks the image to ${MAX_PHOTO_EDGE} px and keeps it on this device.</p>
        <p class="fine fine--warn" id="photo-error" role="alert" hidden></p>
        <button class="btn btn--primary btn--block" id="photo-add" type="submit">Add photo</button>
      </form>
      <p class="section-label" id="photo-summary">Saved photos</p>
      <div class="photo-grid" id="photo-list" aria-live="polite">
        <p class="fine fine--dim">Loading…</p>
      </div>
    </div>`;

  const form = must<HTMLFormElement>(panel, '#photo-form');
  const fileInput = must<HTMLInputElement>(panel, '#photo-file');
  const dateInput = must<HTMLInputElement>(panel, '#photo-date');
  const noteInput = must<HTMLInputElement>(panel, '#photo-note');
  const addButton = must<HTMLButtonElement>(panel, '#photo-add');
  const errorHost = must<HTMLElement>(panel, '#photo-error');
  const list = must<HTMLElement>(panel, '#photo-list');
  const summary = must<HTMLElement>(panel, '#photo-summary');

  function showError(message: string | null): void {
    if (closed) return;
    errorHost.hidden = !message;
    errorHost.textContent = message ?? '';
  }

  async function renderList(): Promise<void> {
    const token = ++renderToken;
    revokeUrls();
    summary.textContent = 'Saved photos';
    list.innerHTML = `<p class="fine fine--dim">Loading…</p>`;
    try {
      const photos = await listProgressPhotos();
      if (closed || token !== renderToken) return;
      if (!photos.length) {
        list.innerHTML = `
          <div class="empty empty--tight">
            <p class="empty__title">No photos yet</p>
            <p class="empty__body">Same light, same pose, once a week. Photos show change that the scale hides.</p>
          </div>`;
        return;
      }

      const photoById = new Map(photos.map((photo) => [photo.id, photo]));
      const totalBytes = photos.reduce((sum, photo) => sum + photo.bytes, 0);
      summary.textContent = `Saved photos · ${photos.length} · ${photoSizeLabel(totalBytes)}`;
      list.innerHTML = photos.map(cardMarkup).join('');
      for (const image of list.querySelectorAll<HTMLImageElement>('img[data-photo]')) {
        const photo = photoById.get(image.dataset.photo ?? '');
        if (!photo) continue;
        const url = URL.createObjectURL(photo.blob);
        urls.set(photo.id, url);
        image.src = url;
      }

      for (const button of list.querySelectorAll<HTMLButtonElement>('[data-view]')) {
        button.addEventListener('click', () => {
          if (closed) return;
          const id = button.dataset.view ?? '';
          const photo = photoById.get(id);
          const url = urls.get(id);
          if (photo && url) openPhotoViewer(photo, url);
        });
      }

      for (const button of list.querySelectorAll<HTMLButtonElement>('[data-delete]')) {
        button.addEventListener('click', async () => {
          if (closed) return;
          const photo = photoById.get(button.dataset.delete ?? '');
          if (!photo) return;
          const ok = await confirmSheet({
            title: 'Delete this photo?',
            body: `${escapeHtml(dayLabel(photo.date))} will be removed from this browser. This cannot be undone.`,
            confirm: 'Delete photo',
            danger: true,
          });
          if (!ok || closed) return;
          button.disabled = true;
          try {
            await deleteProgressPhoto(photo.id);
            if (closed) return;
            toast('Photo deleted');
            await renderList();
          } catch (error) {
            showError(errorText(error));
            toast(errorText(error));
            button.disabled = false;
          }
        });
      }
    } catch (error) {
      if (closed || token !== renderToken) return;
      revokeUrls();
      list.innerHTML = `
        <div class="empty empty--tight">
          <p class="empty__title">Photos are unavailable</p>
          <p class="empty__body">${escapeHtml(errorText(error))}</p>
        </div>`;
    }
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    showError(null);
    const file = fileInput.files?.[0];
    const date = dateInput.value;
    if (!file) {
      showError('Choose a JPEG, PNG or WebP image');
      return;
    }
    if (!isPhotoDate(date)) {
      showError('Choose a valid date');
      return;
    }

    addButton.disabled = true;
    addButton.textContent = 'Saving…';
    try {
      await saveProgressPhoto({ file, date, note: noteInput.value });
      if (closed) return;
      fileInput.value = '';
      noteInput.value = '';
      showError(null);
      toast('Progress photo saved');
      await renderList();
    } catch (error) {
      showError(errorText(error));
    } finally {
      if (!closed) {
        addButton.disabled = false;
        addButton.textContent = 'Add photo';
      }
    }
  });

  void renderList();
}
