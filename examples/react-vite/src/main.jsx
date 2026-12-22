import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';

function App() {
  const [count, setCount] = useState(0);
  return <main style={{ fontFamily: 'system-ui', padding: '4rem' }}>
    <h1>Hello from Caliris and React</h1>
    <button onClick={() => setCount(count + 1)}>Clicked {count} times</button>
  </main>;
}

createRoot(document.getElementById('root')).render(<App />);
