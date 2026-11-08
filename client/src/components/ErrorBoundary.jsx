import { Component } from 'react';

// Last line of defence: if a component crashes while rendering, show a calm Arabic message
// instead of a blank page. Only the message text is logged (component data may be personal).
export class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    console.error('UI error:', error.message);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="wrap error">
        <p className="error__status">!</p>
        <h1>حدث خطأ غير متوقع</h1>
        <p>نعتذر عن ذلك. أعد تحميل الصفحة، وإن استمرت المشكلة فتواصل مع الفرع.</p>
        <button type="button" className="btn" onClick={() => window.location.reload()}>
          إعادة تحميل الصفحة
        </button>
      </main>
    );
  }
}
