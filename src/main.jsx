import React from 'react';
import ReactDOM from 'react-dom/client';
import HazardMapView from './features/hazard-map/HazardMapView.jsx';

const style = document.createElement('style');
style.textContent = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { overflow: hidden; }
`;
document.head.appendChild(style);

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <HazardMapView />
  </React.StrictMode>
);
