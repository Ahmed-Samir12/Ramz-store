import { Icon } from './Icon.jsx';

// The brand: the book mark and the name. Used by the header and the footer.
export function LogoMark() {
  return (
    <span className="logo__mark" aria-hidden="true">
      <Icon name="book" size={24} />
    </span>
  );
}
