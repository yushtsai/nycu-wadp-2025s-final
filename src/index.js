import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import App from './App';
import '@radix-ui/themes/styles.css';
import { Theme } from '@radix-ui/themes';

class ErrorBoundary extends React.Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return { error }; }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div style={{ padding: 24, textAlign: 'center' }}>
        <p>頁面發生錯誤:{String(this.state.error.message || this.state.error)}</p>
        <button onClick={() => { localStorage.removeItem('mode'); window.location.reload(); }}>重新載入</button>
      </div>
    );
  }
}

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  <React.StrictMode>
    <Theme>
      <ErrorBoundary><App /></ErrorBoundary>
    </Theme>
  </React.StrictMode>
);
