// Copies text to the clipboard. Returns true when it worked, false when the browser refused.
// The modern API only exists on https pages (and localhost); on others, and when it is refused, the older
// "select the text and copy" way is tried. Call it from a click or a tap: browsers refuse it otherwise.
export async function copyText(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Refused (permission or focus): try the older way below.
  }
  return legacyCopy(text);
}

function legacyCopy(text) {
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.insetBlockStart = '0';
  area.style.opacity = '0';
  document.body.append(area);
  area.select();
  area.setSelectionRange(0, text.length); // iOS Safari ignores select() alone
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    area.remove();
  }
}
