import { shopMapping } from './data.js';
import { MapApp } from './MapApp.js';

document.addEventListener('DOMContentLoaded', () => {
  const canvas = document.getElementById('map-canvas');
  const toggleBtn = document.getElementById('toggleModeBtn');
  const infoPanel = document.getElementById('info-panel');
  const infoId = document.getElementById('info-id');
  const infoName = document.getElementById('info-name');
  const infoPos = document.getElementById('info-pos');
  const closeInfoBtn = document.getElementById('close-info-btn');

  const mapApp = new MapApp(canvas);

  // Using the Observer pattern to decouple 3D engine events from DOM manipulation
  mapApp.on('objectSelected', (data) => {
    infoId.textContent = data.id;
    infoName.textContent = data.name;
    infoPos.textContent = `X: ${data.position.x.toFixed(2)}, Z: ${data.position.z.toFixed(2)}`;
    infoPanel.style.display = 'block';
  });

  mapApp.on('objectDeselected', () => {
    infoPanel.style.display = 'none';
  });

  mapApp.on('modeChanged', ({ is2D }) => {
    toggleBtn.textContent = is2D ? 'Режим: 2D' : 'Режим: 3D';
  });

  // Initialize map generation by passing the SVG layout and tenant metadata
  mapApp.buildMap('./mall-map.svg', shopMapping);

  // UI Event Listeners
  closeInfoBtn.addEventListener('click', () => {
    mapApp.clearSelection(); 
  });

  toggleBtn.addEventListener('click', () => {
    mapApp.toggleMode();
  });

  // Expose the cleanup method to the global scope (useful for SPA routers or debugging)
  window.destroyMap = () => mapApp.destroy();
});