import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { SVGLoader } from 'three/addons/loaders/SVGLoader.js';
import { Text } from 'troika-three-text';
import { CONFIG } from './config.js';
import { EventEmitter } from './EventEmitter.js';

export class MapApp extends EventEmitter {
  constructor(canvas) {
    super();
    
    this.canvas = canvas;
    this.is2DMode = false;
    this.isTransitioning = false;
    this.targetState = { scaleY: 1 };
    this.orthoHeight = CONFIG.camera.orthoHeight;
    this.animationFrameId = null;
    this.needsRaycast = true; 
    this.lastCameraPos = new THREE.Vector3();
    this.lastCameraQuat = new THREE.Quaternion();
    this.lastScaleY = 1;
    
    this.raycaster = new THREE.Raycaster();
    this.mouse = new THREE.Vector2();
    this.pointerDownPos = new THREE.Vector2();
    
    // Using instance IDs for raycasting instead of individual Mesh references to support BatchedMesh
    this.hoveredInstanceId = null;
    this.selectedInstanceId = null;
    
    this.batchedShops = null;
    // Maps BatchedMesh instanceId to shop metadata (id, name, originalColor, position)
    this.batchData = new Map(); 
    
    this.textLabels = [];
    this.tempVec = new THREE.Vector3();

    this.init();
  }

  init() {
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(window.devicePixelRatio);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(CONFIG.colors.background);

    const aspect = window.innerWidth / window.innerHeight;
    
    this.cameraPersp = new THREE.PerspectiveCamera(CONFIG.camera.fov, aspect, CONFIG.camera.near, CONFIG.camera.far);
    this.cameraOrtho = new THREE.OrthographicCamera(
      -CONFIG.camera.orthoFrustum * aspect, CONFIG.camera.orthoFrustum * aspect, 
      CONFIG.camera.orthoFrustum, -CONFIG.camera.orthoFrustum, 
      CONFIG.camera.near, CONFIG.camera.far
    );
    
    this.cameraPersp.position.copy(CONFIG.camera.startPosPersp);
    this.cameraOrtho.position.copy(CONFIG.camera.startPosOrtho); 
    this.cameraOrtho.lookAt(0, 0, 0);
    
    this.activeCamera = this.cameraPersp;

    this.controls = new OrbitControls(this.activeCamera, this.renderer.domElement);
    this.controls.minDistance = CONFIG.camera.minDistance;  
    this.controls.maxDistance = CONFIG.camera.maxDistance; 
    this.controls.maxPolarAngle = Math.PI / 2 - CONFIG.camera.polarOffset;

    this.scene.add(new THREE.AmbientLight(0xffffff, CONFIG.light.ambientIntensity));
    const dirLight = new THREE.DirectionalLight(0xffffff, CONFIG.light.dirIntensity);
    dirLight.position.copy(CONFIG.light.dirPosition);
    this.scene.add(dirLight);

    this.shopsGroup = new THREE.Group();
    this.labelsGroup = new THREE.Group();
    this.scene.add(this.shopsGroup);
    this.scene.add(this.labelsGroup);

    this.setupEvents();
    this.animate();
  }

  buildMap(svgUrl, shopMapping) {
    const loader = new SVGLoader();

    loader.load(svgUrl, (data) => {
      const paths = data.paths;
      const extrudeSettings = { depth: CONFIG.map.shopHeight, bevelEnabled: false };
      
      const tempGeometries = [];
      const tempUserData = [];

      // Extract raw geometries from SVG paths
      paths.forEach((path) => {
        const pathId = path.userData?.node?.id || '';
        const shapes = SVGLoader.createShapes(path);
        
        shapes.forEach((shape) => {
          const geometry = new THREE.ExtrudeGeometry(shape, extrudeSettings);
          geometry.rotateX(Math.PI / 2); 
          
          tempGeometries.push(geometry);
          tempUserData.push({ svgId: pathId });
        });
      });

      if (tempGeometries.length === 0) return;

      // Calculate global bounding box to center and scale the entire map uniformly
      const box = new THREE.Box3();
      tempGeometries.forEach(geo => {
          geo.computeBoundingBox();
          box.union(geo.boundingBox);
      });
      
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());

      const scaleFactor = Math.min(
        (CONFIG.map.floorWidth * 0.9) / size.x,
        (CONFIG.map.floorDepth * 0.9) / size.z
      );

      // Pre-calculate vertex and index counts required for BatchedMesh initialization
      let totalVertexCount = 0;
      let totalIndexCount = 0;

      tempGeometries.forEach((geo) => {
        // Apply local transformations before batching
        geo.translate(-center.x, -center.y, -center.z);
        geo.scale(scaleFactor, 1, scaleFactor);
        geo.computeBoundingBox();

        totalVertexCount += geo.attributes.position.count;
        if (geo.index) totalIndexCount += geo.index.count;
      });

      // Initialize a single BatchedMesh to drastically reduce draw calls
      const material = new THREE.MeshLambertMaterial();
      this.batchedShops = new THREE.BatchedMesh(
        tempGeometries.length, 
        totalVertexCount, 
        totalIndexCount, 
        material
      );

      let fallbackShopIndex = 1;

      tempGeometries.forEach((geo, index) => {
        const uData = tempUserData[index];
        const meshBox = geo.boundingBox;
        const meshSize = meshBox.getSize(new THREE.Vector3());
        const meshCenter = meshBox.getCenter(new THREE.Vector3());

        // Filter out microscopic SVG artifacts that shouldn't be rendered
        if (meshSize.x < 0.5 && meshSize.z < 0.5) return;

        const color = new THREE.Color().setHSL(Math.random(), 0.75, 0.55).getHex();

        let currentId = uData.svgId;
        if (!currentId) {
            currentId = `shop_${fallbackShopIndex.toString().padStart(3, '0')}`;
            fallbackShopIndex++;
        }

        const shopData = shopMapping[currentId];
        let name = `Магазин №${currentId.replace('shop_', '')}`;
        let customScale = 1;
        let customOffset = { x: 0, z: 0 };

        if (shopData) {
          if (typeof shopData === 'string') {
            name = shopData;
          } else {
            name = shopData.name;
            if (shopData.scale) customScale = shopData.scale;
            if (shopData.offset) customOffset = shopData.offset;
          }
        }

        // Register geometry, instantiate it, and apply instance-specific color
        const geometryId = this.batchedShops.addGeometry(geo);
        const instanceId = this.batchedShops.addInstance(geometryId);
        this.batchedShops.setColorAt(instanceId, new THREE.Color(color));

        this.batchData.set(instanceId, {
          id: currentId,
          name: name.replace('\n', ' '), 
          originalColor: color,
          position: meshCenter
        });

        const myText = new Text();
        myText.text = name;
        myText.color = CONFIG.colors.text; 
        myText.anchorX = 'center';
        myText.anchorY = 'bottom';
        
        myText.position.set(
          meshCenter.x + customOffset.x, 
          meshBox.max.y + CONFIG.labels.yOffset, 
          meshCenter.z + customOffset.z
        ); 
        
        myText.maxWidth = meshSize.x * 0.85; 
        myText.whiteSpace = 'normal'; 
        myText.textAlign = 'center';

        const minDimension = Math.min(meshSize.x, meshSize.z);
        let dynamicFontSize = minDimension * 0.15;

        // Auto-scale font size to prevent text overflow
        const approxTextWidth = name.length * (dynamicFontSize * 0.6);
        if (approxTextWidth > myText.maxWidth && !name.includes('\n')) {
          const textScale = myText.maxWidth / approxTextWidth;
          dynamicFontSize *= textScale;
        }

        const minFontSize = 0.3; 
        const maxFontSize = 3.0; 
        
        myText.fontSize = THREE.MathUtils.clamp(dynamicFontSize, minFontSize, maxFontSize) * customScale;
        myText.quaternion.copy(this.activeCamera.quaternion);

        this.labelsGroup.add(myText);
        this.textLabels.push(myText);

        geo.dispose();
      });

      this.shopsGroup.add(this.batchedShops);

      const floorGeo = new THREE.PlaneGeometry(CONFIG.map.floorWidth, CONFIG.map.floorDepth);
      const floorMat = new THREE.MeshLambertMaterial({ color: CONFIG.colors.floor });
      const floor = new THREE.Mesh(floorGeo, floorMat);
      floor.rotation.x = -Math.PI / 2;
      
      const finalBox = new THREE.Box3().setFromObject(this.shopsGroup);
      floor.position.y = finalBox.min.y;
      this.scene.add(floor);
      this.lastScaleY = -1;
    });
  }

  clearSelection() {
    if (this.selectedInstanceId !== null && this.selectedInstanceId !== undefined) {
      const sData = this.batchData.get(this.selectedInstanceId);
      if (sData) {
        this.batchedShops.setColorAt(this.selectedInstanceId, new THREE.Color(sData.originalColor));
      }
      this.selectedInstanceId = null;
      this.emit('objectDeselected'); 
    }
  }

  toggleMode() {
    if (this.isTransitioning) return; 

    this.is2DMode = !this.is2DMode;
    this.isTransitioning = true;
    this.controls.enabled = false;

    this.emit('modeChanged', { is2D: this.is2DMode }); 

    // Use spherical coordinates to smoothly interpolate the camera over the target
    const offset = new THREE.Vector3().copy(this.activeCamera.position).sub(this.controls.target);
    const startSpherical = new THREE.Spherical().setFromVector3(offset);
    const endSpherical = new THREE.Spherical().copy(startSpherical);
    
    if (this.is2DMode) {
      // Force overhead view (phi near 0 to avoid gimbal lock)
      endSpherical.phi = 0.000001; 
      endSpherical.theta = 0; 

      let progress = 0;
      const animateTo2D = () => {
        progress += CONFIG.interaction.animSpeed; 
        if (progress <= 1) {
          const ease = progress < 0.5 ? 2 * Math.pow(progress, 2) : 1 - Math.pow(-2 * progress + 2, 2) / 2;
          
          const currentRadius = THREE.MathUtils.lerp(startSpherical.radius, endSpherical.radius, ease);
          const currentPhi = THREE.MathUtils.lerp(startSpherical.phi, endSpherical.phi, ease);
          
          // Ensure shortest path rotation for theta
          let startTheta = startSpherical.theta;
          let endTheta = endSpherical.theta;
          while (endTheta - startTheta > Math.PI) startTheta += Math.PI * 2;
          while (endTheta - startTheta < -Math.PI) startTheta -= Math.PI * 2;
          const currentTheta = THREE.MathUtils.lerp(startTheta, endTheta, ease);
          
          const offsetVec = new THREE.Vector3().setFromSphericalCoords(currentRadius, currentPhi, currentTheta);
          this.cameraPersp.position.copy(this.controls.target).add(offsetVec);
          this.cameraPersp.lookAt(this.controls.target);
          requestAnimationFrame(animateTo2D);
        } else {
          // Switch to Orthographic camera upon reaching the top
          const dist = endSpherical.radius;
          const fov = this.cameraPersp.fov * (Math.PI / 180);
          this.orthoHeight = 2 * dist * Math.tan(fov / 2); 

          const aspect = window.innerWidth / window.innerHeight;
          this.cameraOrtho.zoom = 1;
          this.cameraOrtho.left = -this.orthoHeight * aspect / 2;
          this.cameraOrtho.right = this.orthoHeight * aspect / 2;
          this.cameraOrtho.top = this.orthoHeight / 2;
          this.cameraOrtho.bottom = -this.orthoHeight / 2;
          
          this.cameraOrtho.position.copy(this.cameraPersp.position);
          this.cameraOrtho.quaternion.copy(this.cameraPersp.quaternion);
          this.cameraOrtho.updateProjectionMatrix();

          this.activeCamera = this.cameraOrtho;
          this.controls.object = this.activeCamera;
          this.controls.minPolarAngle = 0;
          this.controls.maxPolarAngle = 0; 
          this.controls.enabled = true;
          this.isTransitioning = false;
          this.needsRaycast = true;
        }
      };
      animateTo2D();
      this.targetState.scaleY = 0.01; 
      
    } else {
      startSpherical.radius = startSpherical.radius / this.cameraOrtho.zoom;
      this.cameraOrtho.zoom = 1;
      this.cameraOrtho.updateProjectionMatrix();

      const initialOffset = new THREE.Vector3().setFromSpherical(startSpherical);
      this.cameraPersp.position.copy(this.controls.target).add(initialOffset);
      
      this.activeCamera = this.cameraPersp;
      this.controls.object = this.activeCamera;

      endSpherical.phi = Math.PI / 3; 

      let progress = 0;
      const animateTo3D = () => {
        progress += CONFIG.interaction.animSpeed;
        if (progress <= 1) {
          const ease = progress < 0.5 ? 2 * Math.pow(progress, 2) : 1 - Math.pow(-2 * progress + 2, 2) / 2;
          
          const currentRadius = THREE.MathUtils.lerp(startSpherical.radius, endSpherical.radius, ease);
          const currentPhi = THREE.MathUtils.lerp(startSpherical.phi, endSpherical.phi, ease);
          const currentTheta = THREE.MathUtils.lerp(startSpherical.theta, endSpherical.theta, ease);
          
          const offsetVec = new THREE.Vector3().setFromSphericalCoords(currentRadius, currentPhi, currentTheta);
          this.cameraPersp.position.copy(this.controls.target).add(offsetVec);
          this.cameraPersp.lookAt(this.controls.target);
          requestAnimationFrame(animateTo3D);
        } else {
          this.controls.maxPolarAngle = Math.PI / 2 - CONFIG.camera.polarOffset;
          this.controls.enabled = true;
          this.isTransitioning = false;
          this.needsRaycast = true;
        }
      };
      animateTo3D();
      this.targetState.scaleY = 1; 
    }
  }

  onPointerMove = (event) => {
    this.mouse.x = (event.clientX / window.innerWidth) * 2 - 1;
    this.mouse.y = -(event.clientY / window.innerHeight) * 2 + 1;
    this.needsRaycast = true; 
  };

  onPointerDown = (event) => {
    this.pointerDownPos.x = event.clientX;
    this.pointerDownPos.y = event.clientY;
  };

  onPointerUp = (event) => {
    const diffX = Math.abs(event.clientX - this.pointerDownPos.x);
    const diffY = Math.abs(event.clientY - this.pointerDownPos.y);

    // Prevent interpreting drag interactions (pan/rotate) as clicks
    if (diffX > CONFIG.interaction.clickTolerance || diffY > CONFIG.interaction.clickTolerance) return;
    if (!this.batchedShops) return;

    this.mouse.x = (event.clientX / window.innerWidth) * 2 - 1;
    this.mouse.y = -(event.clientY / window.innerHeight) * 2 + 1;

    this.raycaster.setFromCamera(this.mouse, this.activeCamera);
    
    const intersects = this.raycaster.intersectObject(this.batchedShops);

    if (intersects.length > 0 && intersects[0].batchId !== undefined) {
      const instanceId = intersects[0].batchId;
      
      this.clearSelection();
      
      this.selectedInstanceId = instanceId;
      this.batchedShops.setColorAt(this.selectedInstanceId, new THREE.Color(CONFIG.colors.selected)); 
      this.hoveredInstanceId = instanceId; 
      
      const shopData = this.batchData.get(instanceId);
      if (shopData) {
        this.emit('objectSelected', shopData); 
      }
    } else {
      this.clearSelection();
    }
  };

  onWindowResize = () => {
    const aspect = window.innerWidth / window.innerHeight;
    
    this.cameraPersp.aspect = aspect;
    this.cameraPersp.updateProjectionMatrix();

    this.cameraOrtho.left = -this.orthoHeight * aspect / 2;
    this.cameraOrtho.right = this.orthoHeight * aspect / 2;
    this.cameraOrtho.top = this.orthoHeight / 2;
    this.cameraOrtho.bottom = -this.orthoHeight / 2;
    this.cameraOrtho.updateProjectionMatrix();

    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.needsRaycast = true;
  };

  onKeyDown = (e) => {
    if (e.code === 'Space') this.toggleMode();
  };

  setupEvents() {
    this.controls.addEventListener('start', () => this.isTransitioning = false);
    this.controls.addEventListener('change', () => this.needsRaycast = true);
    
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('resize', this.onWindowResize);
    window.addEventListener('keydown', this.onKeyDown);
  }

  animate = () => {
    this.animationFrameId = requestAnimationFrame(this.animate);
    
    // Process instance-level hover logic only when necessary (mouse moved)
    if (!this.isTransitioning && this.batchedShops && this.needsRaycast) {
        this.raycaster.setFromCamera(this.mouse, this.activeCamera);
        const intersects = this.raycaster.intersectObject(this.batchedShops);
        
        if (intersects.length > 0 && intersects[0].batchId !== undefined) {
            document.body.style.cursor = 'pointer'; 
            const instanceId = intersects[0].batchId; 
            
            if (this.hoveredInstanceId !== instanceId) {
                // Restore previous hovered instance color
                if (this.hoveredInstanceId !== null && this.hoveredInstanceId !== this.selectedInstanceId) {
                    const oldData = this.batchData.get(this.hoveredInstanceId);
                    if (oldData) {
                        this.batchedShops.setColorAt(this.hoveredInstanceId, new THREE.Color(oldData.originalColor));
                    }
                }
                
                this.hoveredInstanceId = instanceId;
                
                // Blend hover color (unless the instance is currently selected)
                if (this.hoveredInstanceId !== this.selectedInstanceId) {
                    const currentData = this.batchData.get(this.hoveredInstanceId);
                    if (currentData) {
                        const hoverColor = new THREE.Color(currentData.originalColor)
                            .lerp(new THREE.Color(CONFIG.colors.hoverTarget), CONFIG.interaction.hoverLerp);
                        this.batchedShops.setColorAt(this.hoveredInstanceId, hoverColor);
                    }
                }
            }
        } else {
            document.body.style.cursor = 'default';
            if (this.hoveredInstanceId !== null) {
                if (this.hoveredInstanceId !== this.selectedInstanceId) {
                    const oldData = this.batchData.get(this.hoveredInstanceId);
                    if (oldData) {
                        this.batchedShops.setColorAt(this.hoveredInstanceId, new THREE.Color(oldData.originalColor));
                    }
                }
                this.hoveredInstanceId = null;
            }
        }
        this.needsRaycast = false; 
    }

    this.controls.target.y = 0;
    
    // Smoothly flatten/extrude the map geometry
    this.shopsGroup.scale.y = THREE.MathUtils.lerp(this.shopsGroup.scale.y, this.targetState.scaleY, CONFIG.interaction.lerpSpeed);

    const scaleChanged = Math.abs(this.shopsGroup.scale.y - this.lastScaleY) > 0.0001;
    const cameraMoved = !this.activeCamera.position.equals(this.lastCameraPos) || !this.activeCamera.quaternion.equals(this.lastCameraQuat);

    // Optimize text updates: recalculate fading/position only during movement or transition
    if (scaleChanged || cameraMoved || this.isTransitioning) {
      this.textLabels.forEach(label => {
        label.position.y = (CONFIG.map.shopHeight * this.shopsGroup.scale.y) + CONFIG.labels.yOffset; 
        label.quaternion.copy(this.activeCamera.quaternion);

        label.getWorldPosition(this.tempVec);
        const distSq = this.activeCamera.position.distanceToSquared(this.tempVec);
        const maxDistSq = CONFIG.labels.maxDist * CONFIG.labels.maxDist;

        if (distSq > maxDistSq && !this.is2DMode) {
          label.visible = false;
        } else {
          label.visible = true;
          if (!this.is2DMode) {
            const distance = Math.sqrt(distSq); 
            let t = (distance - CONFIG.labels.minDist) / (CONFIG.labels.maxDist - CONFIG.labels.minDist);
            t = Math.max(0, Math.min(1, t));
            const opacity = 1 - Math.pow(t, 2);
            label.fillOpacity = opacity;
            label.outlineOpacity = opacity; 
          } else {
            label.fillOpacity = 1;
            label.outlineOpacity = 1;
          }
        }
      });
      
      this.lastCameraPos.copy(this.activeCamera.position);
      this.lastCameraQuat.copy(this.activeCamera.quaternion);
      this.lastScaleY = this.shopsGroup.scale.y;
    }

    if (!this.isTransitioning) this.controls.update();
    this.renderer.render(this.scene, this.activeCamera); 
  };

  destroy() {
    cancelAnimationFrame(this.animationFrameId);

    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('resize', this.onWindowResize);
    window.removeEventListener('keydown', this.onKeyDown);

    this.controls.dispose();
    this.textLabels.forEach(label => label.dispose());
    this.batchData.clear();

    this.scene.remove(this.shopsGroup);
    this.scene.remove(this.labelsGroup);
    this.shopsGroup.clear();
    this.labelsGroup.clear();

    // Deep disposal to prevent memory leaks in SPAs
    this.scene.traverse((object) => {
      if (!object.isMesh) return;
      if (object.geometry) object.geometry.dispose();
      if (object.material) {
        if (Array.isArray(object.material)) {
          object.material.forEach(m => m.dispose());
        } else {
          object.material.dispose();
        }
      }
    });

    this.renderer.dispose();
    this.renderer.forceContextLoss(); 
  }
}