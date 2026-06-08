import * as THREE from 'three';

export const CONFIG = {
  // Settings for generating the layout and dimensions of the map
  map: {
    totalShops: 100,      // Total number of generated shops
    width: 100,           // Maximum width of a row before wrapping to the next line
    gap: 1,               // Distance between adjacent shops
    shopHeight: 2,        // Y-axis height (thickness) of the 3D shop blocks
    shopMinSize: 3,       // Minimum width/depth for a generated shop
    shopVarSize: 5,       // Additional random variance applied to the shop's size
    floorWidth: 110,      // Width of the floor plane
    floorDepth: 80        // Depth (Z-axis) of the floor plane
  },
  
  // Hexadecimal color values used throughout the scene
  colors: {
    background: 0xe0e0e0, // Scene background color
    floor: 0xcccccc,      // Floor plane color
    text: 0xffffff,       // Default text color for labels
    hoverTarget: 0xffffff,// Target color to blend towards when a shop is hovered
    selected: 0xdd0000    // Color applied to the currently selected shop
  },
  
  // Settings for both Perspective (3D) and Orthographic (2D) cameras
  camera: {
    fov: 45,              // Field of view for the Perspective camera
    near: 1,              // Near clipping plane
    far: 1000,            // Far clipping plane
    orthoFrustum: 50,     // Base frustum size for the Orthographic camera
    orthoHeight: 100,     // Initial view height calculation for the 2D mode
    minDistance: 20,      // Minimum zoom-in distance (OrbitControls)
    maxDistance: 250,     // Maximum zoom-out distance (OrbitControls)
    polarOffset: 0.05,    // Buffer to prevent the camera from clipping below the floor
    
    // Initial starting positions for the cameras
    startPosPersp: new THREE.Vector3(0, 60, 80), 
    startPosOrtho: new THREE.Vector3(0, 100, 0)  
  },
  
  // Scene lighting settings
  light: {
    ambientIntensity: 0.6, // Intensity of the global AmbientLight
    dirIntensity: 0.8,     // Intensity of the DirectionalLight (sun)
    dirPosition: new THREE.Vector3(50, 100, 50) // Position of the DirectionalLight
  },
  
  // Settings for the 3D text labels (Troika-Three-Text)
  labels: {
    fontSize: 0.7,        // Default base font size
    yOffset: 0,         // Vertical gap between the top of the shop block and the text
    minDist: 40,          // Distance at which labels begin to fade out
    maxDist: 150          // Distance at which labels become completely invisible
  },
  
  // Settings for mouse interactions and animations
  interaction: {
    clickTolerance: 15,   // Max pixel movement allowed between pointerdown/up to register as a click (vs drag)
    hoverLerp: 0.5,       // Interpolation factor for color blending on hover
    animSpeed: 0.02,      // Progression speed for the 2D/3D camera transition
    lerpSpeed: 0.1        // Interpolation speed for smoothly flattening/raising the shops
  }
};