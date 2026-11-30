import React from 'react';
import { isChunkLoadError, reloadAfterUpload } from '../utils/chunkReload.js';

// Without this an error while drawing any page leaves a blank white screen.
export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    if (isChunkLoadError(error)) reloadAfterUpload();
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="app-failed" role="alert" dir="rtl">
        <h1>تعذّر عرض الصفحة</h1>
        <p>ربما صدر تحديث للموقع أو انقطع الاتصال. أعد تحميل الصفحة للمتابعة.</p>
        <button type="button" onClick={() => window.location.reload()}>
          إعادة تحميل الصفحة
        </button>
      </div>
    );
  }
}
