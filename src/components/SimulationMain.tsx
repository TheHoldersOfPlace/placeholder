'use client'
import { useEffect, useRef } from "react";
import * as THREE from "three";

// 3d portions of the sim page + three.js rendering

export default function SimulationMain() {
    const mountRef = useRef<HTMLDivElement>(null); // ref to div element where scene will be mounted

    // scene
    useEffect(() => {
        const mount = mountRef.current;
        if (!mount) return;

        const scene = new THREE.Scene();

        // scene/material data ----------------------------
        scene.background = new THREE.Color(0x000000); 

        // water plane
        const bgPlane = new THREE.PlaneGeometry(2,2); // bypassing camera matrices to normalize coords to -1, 1
        const bgMat = new THREE.ShaderMaterial({
            depthTest: false,
            depthWrite: false,
            uniforms: {
                u_time: { value: 0.0 },
                u_resolution: { value: new THREE.Vector2(1, 1) },
            },
            vertexShader: `
                varying vec2 vUv;

                void main() {
                    vUv = uv;
                    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                }
            `,
            fragmentShader: `
                uniform float u_time;
                uniform vec2 u_resolution;
                varying vec2 vUv;

                #define HASHSCALE 0.1031

                // utility functions
                float hash(float p) {
                    vec3 p3  = fract(vec3(p) * HASHSCALE);
                    p3 += dot(p3, p3.yzx + 19.19);
                    return fract((p3.x + p3.y) * p3.z);
                }

                float sparkles(vec2 uv) {
                    float cellSize = 2.75;
                    vec2 grid = uv * u_resolution / cellSize; // roughly 18px per cell
                    vec2 cell = floor(grid);
                    float seed = cell.x + cell.y * 57.0;

                    // Keep points away from cell edges so the tiny dots don't get clipped.
                    vec2 point = 0.30 + 0.40 * vec2(
                        hash(seed + 1.0),
                        hash(seed + 2.0)
                    );

                    vec2 delta = (fract(grid) - point) * cellSize;
                    //float dotMask = 1.0 - smoothstep(0.8, 1.8, length(delta));
                    float dotMask = 1.0 - smoothstep(2., 4.5, length(delta));
                    float selected = step(0.996, hash(seed + 3.0));
                    float phase = hash(seed + 4.0) * 6.28318;
                    float pulse = pow(0.5 + 0.5 * sin(u_time * 2.5 + phase), 8.0);
                    //float pulse = 1.0;

                    return dotMask * selected * pulse;
                }

                float fade(float t) { return t*t*t*(t*(6.*t-15.)+10.); }

                vec3 fade(vec3 t) {return t*t*t*(t*(t*6.0-15.0)+10.0);}
                vec4 permute(vec4 x){return mod(((x*34.0)+1.0)*x, 289.0);}
                vec4 taylorInvSqrt(vec4 r){return 1.79284291400159 - 0.85373472095314 * r;}

                float grad(float hash, float p) {
                    int i = int(1e4*hash);
                    return (i) == 0 ? p : -p;
                }

                // noise functions
                float perlinNoise1D(float p) {
                    float pi = floor(p), pf = p - pi, w = fade(pf);
                    return mix(grad(hash(pi), pf), grad(hash(pi + 1.0), pf - 1.0), w) * 2.0;
                }

                float fbm(float pos, int octaves, float persistence) {
                    float total = 0., frequency = 1., amplitude = 1., maxValue = 0.;
                    for(int i = 0; i < octaves; ++i) 
                    {
                        total += perlinNoise1D(pos * frequency) * amplitude;
                        maxValue += amplitude;
                        amplitude *= persistence;
                        frequency *= 2.;
                    }
                    return total / maxValue;
                }

                float cnoise(vec3 P) {
                    vec3 Pi0 = floor(P); // Integer part for indexing
                    vec3 Pi1 = Pi0 + vec3(1.0); // Integer part + 1
                    Pi0 = mod(Pi0, 289.0);
                    Pi1 = mod(Pi1, 289.0);
                    vec3 Pf0 = fract(P); // Fractional part for interpolation
                    vec3 Pf1 = Pf0 - vec3(1.0); // Fractional part - 1.0
                    vec4 ix = vec4(Pi0.x, Pi1.x, Pi0.x, Pi1.x);
                    vec4 iy = vec4(Pi0.yy, Pi1.yy);
                    vec4 iz0 = Pi0.zzzz;
                    vec4 iz1 = Pi1.zzzz;

                    vec4 ixy = permute(permute(ix) + iy);
                    vec4 ixy0 = permute(ixy + iz0);
                    vec4 ixy1 = permute(ixy + iz1);

                    vec4 gx0 = ixy0 / 7.0;
                    vec4 gy0 = fract(floor(gx0) / 7.0) - 0.5;
                    gx0 = fract(gx0);
                    vec4 gz0 = vec4(0.5) - abs(gx0) - abs(gy0);
                    vec4 sz0 = step(gz0, vec4(0.0));
                    gx0 -= sz0 * (step(0.0, gx0) - 0.5);
                    gy0 -= sz0 * (step(0.0, gy0) - 0.5);

                    vec4 gx1 = ixy1 / 7.0;
                    vec4 gy1 = fract(floor(gx1) / 7.0) - 0.5;
                    gx1 = fract(gx1);
                    vec4 gz1 = vec4(0.5) - abs(gx1) - abs(gy1);
                    vec4 sz1 = step(gz1, vec4(0.0));
                    gx1 -= sz1 * (step(0.0, gx1) - 0.5);
                    gy1 -= sz1 * (step(0.0, gy1) - 0.5);

                    vec3 g000 = vec3(gx0.x,gy0.x,gz0.x);
                    vec3 g100 = vec3(gx0.y,gy0.y,gz0.y);
                    vec3 g010 = vec3(gx0.z,gy0.z,gz0.z);
                    vec3 g110 = vec3(gx0.w,gy0.w,gz0.w);
                    vec3 g001 = vec3(gx1.x,gy1.x,gz1.x);
                    vec3 g101 = vec3(gx1.y,gy1.y,gz1.y);
                    vec3 g011 = vec3(gx1.z,gy1.z,gz1.z);
                    vec3 g111 = vec3(gx1.w,gy1.w,gz1.w);

                    vec4 norm0 = taylorInvSqrt(vec4(dot(g000, g000), dot(g010, g010), dot(g100, g100), dot(g110, g110)));
                    g000 *= norm0.x;
                    g010 *= norm0.y;
                    g100 *= norm0.z;
                    g110 *= norm0.w;
                    vec4 norm1 = taylorInvSqrt(vec4(dot(g001, g001), dot(g011, g011), dot(g101, g101), dot(g111, g111)));
                    g001 *= norm1.x;
                    g011 *= norm1.y;
                    g101 *= norm1.z;
                    g111 *= norm1.w;

                    float n000 = dot(g000, Pf0);
                    float n100 = dot(g100, vec3(Pf1.x, Pf0.yz));
                    float n010 = dot(g010, vec3(Pf0.x, Pf1.y, Pf0.z));
                    float n110 = dot(g110, vec3(Pf1.xy, Pf0.z));
                    float n001 = dot(g001, vec3(Pf0.xy, Pf1.z));
                    float n101 = dot(g101, vec3(Pf1.x, Pf0.y, Pf1.z));
                    float n011 = dot(g011, vec3(Pf0.x, Pf1.yz));
                    float n111 = dot(g111, Pf1);

                    vec3 fade_xyz = fade(Pf0);
                    vec4 n_z = mix(vec4(n000, n100, n010, n110), vec4(n001, n101, n011, n111), fade_xyz.z);
                    vec2 n_yz = mix(n_z.xy, n_z.zw, fade_xyz.y);
                    float n_xyz = mix(n_yz.x, n_yz.y, fade_xyz.x); 
                    return 2.2 * n_xyz;
                }

                // ref: https://www.shadertoy.com/view/lljGDt
                float rays(vec2 raySource, vec2 rayDir, vec2 coord, float seedA, float seedB, float speed) {
                    vec2 rayToCoord = coord - raySource;
                    float cosAngle = dot(normalize(rayToCoord), rayDir);
                    return clamp(
                        (0.45 + 0.15 * sin(cosAngle * seedA + u_time * speed)) +
                        (0.3 + 0.2 * cos(-cosAngle * seedB + u_time * speed)),
                        0.0, 1.0) *
                        clamp((u_resolution.x - length(rayToCoord)) / u_resolution.x, 0.5, 1.0
                    );
                }

                // ref: https://www.shadertoy.com/view/NsySWG 
                // restricts underwater surface to be below simulated "waves"
                vec4 waterSurface(vec2 uv, vec4 waterCol) {
                    float noise = .02 * (fbm(uv.x * 5. + u_time/6., 12, .01) + fbm(uv.x * 2. + u_time/4., 17, .1)); // wave height
                    float noise2 = .04 * (fbm(uv.x * 5. + (u_time + 35.)/6., 12, .01) + fbm(uv.x * 2. + (u_time + 34.)/4., 17, .1));
                    
                    float d = (uv.y + noise - 0.15) * 230.; // wave boundary 1
                    float d2 = (uv.y + 0.01 + noise2 - 0.15) * 230.; // wave boundary 2

                    // fill in area between curves; TODO: add specular
                    if (uv.y >= min(d,d2) && uv.y <= max(d,d2)) {
                        // animated noise mask
                        float mask = smoothstep(0.1, 0.85, cnoise(vec3(uv.x * 70. + u_time/1., uv.y * 250. + u_time/2., u_time/2.)));
                        vec3 highlightTint = vec3(1., 1., 1.0);

                        if (uv.y >= d) { // "above"
                            waterCol = vec4(.7,.9,1.,1.);
                            //waterCol.rgb += vec3(sparkles(uv) * 2.0) * mask;
                            waterCol.rgb += vec3(sparkles(uv) * 2.0);
                        } else if (uv.y >= d2) { // "below"
                            waterCol *= vec4(0.7,0.8,0.8,0.1);
                            highlightTint = vec3(0.12, 0.25, 0.45);
                        }
                        float highlightAlpha = mask * 0.75;
                        waterCol.rgb = mix(waterCol.rgb, highlightTint, highlightAlpha);
                    }

                    float comb = max(d, d2); // combined height of both fns
                    float t = clamp(comb, 0., 1.); // mix degree
                    
                    vec4 skyColor = vec4(0.167, 0.296, 0.49, 1.0); // will change to lerp or something
                    skyColor = mix(vec4(0.051, 0.075, 0.302, 1.0), vec4(0.314, 0.529, 0.702,1.0), (uv.y + 0.5)/.5); // man idk
                    //waterCol *= skyColor + 0.3; // post processing on water
                    vec4 result = vec4(mix(skyColor, waterCol, t));
                    return result;
                } 

                vec2 bubble(vec2 uv, float scale) {
                    if (uv.y < 0.2) return vec2(0.0);

                    vec2 grid = uv * vec2(u_resolution.x / u_resolution.y, 1.0) * scale;
                    float column = floor(grid.x);
                    float seed = hash(column + 7.31);
                    float current = step(0.72, hash(seed + 11.7));
                    float speed = mix(0.05, 0.1, hash(seed + 23.4));
                    float phase = fract(u_time * speed + hash(seed + 37.1));
                    float radius = mix(0.06, 0.12, hash(seed + 51.8));
                    float centerX = column + mix(0.2, 0.8, hash(seed + 66.2)) +
                        perlinNoise1D(u_time * 0.3 + column * 7.0) * 0.06;
                    float centerY = mix(scale + radius, 0.2 * scale, phase);

                    vec2 delta = grid - vec2(centerX, centerY);
                    float distanceToCenter = length(delta);
                    float outer = 1.0 - smoothstep(radius, radius + 0.025, distanceToCenter);
                    float inner = 1.0 - smoothstep(radius * 0.75, radius, distanceToCenter);
                    float ring = max(outer - inner, 0.0) * current;
                    float highlight = (1.0 - smoothstep(
                        radius * 0.1,
                        radius * 0.35,
                        length(delta + vec2(radius * 0.3))
                    )) * current;
                    float opacity = smoothstep(0.2, 0.34, uv.y);

                    return vec2(ring, max(ring * 0.4, highlight)) * opacity;
                }

                void main() {
                    vec2 uv = gl_FragCoord.xy / u_resolution.xy;
                    uv.y = 1.0 - uv.y; // flip y for correct orientation
                    vec2 coord = vec2(gl_FragCoord.x, u_resolution.y - gl_FragCoord.y);

                    // rays
                    vec2 rayPos1 = vec2(u_resolution.x * 0.7, u_resolution.y * -0.4);
                    vec2 rayDir1 = normalize(vec2(1.0,-0.116));
                    float raySeedA1 = 36.1;
                    float raySeedB1 = 21.6;
                    float raySpeed1 = .8;

                    vec2 rayPos2 = vec2(u_resolution.x * 0.8, u_resolution.y * -0.3);
                    vec2 rayDir2 = normalize(vec2(1.0, 0.241));
                    const float raySeedA2 = 22.8;
                    const float raySeedB2 = 18.0;
                    const float raySpeed2 = .5;

                    // sun ray color per frag
                    vec4 rays1 = vec4(1.0, 1.0, 1.0, 1.0) *
                        rays(rayPos1, rayDir1, coord, raySeedA1, raySeedB1, raySpeed1);
                    vec4 rays2 = vec4(1.0,1.0,1.0,1.0) *
                        rays(rayPos2, rayDir2, coord, raySeedA2, raySeedB2, raySpeed2);


                    vec4 baseCol = vec4(0.047, 0.192, 0.259, 1.0);
                    vec4 rayCol = rays1 * 0.5 + rays2 * 0.4;

                    vec4 waterCol = baseCol + rayCol;

                    vec2 bubbles = bubble(uv, 32.0);
                    waterCol.rgb += vec3(bubbles.x, bubbles.y, bubbles.x) * 0.5;

                    // brightness adjustments (gradient effect)
                    float brightness = 1.0 - (coord.y / u_resolution.y);
                    waterCol.r *= 0.1 + (brightness * 0.7);
                    waterCol.g *= 0.3 + (brightness * 0.6);
                    waterCol.b *= 0.6 + (brightness * 0.4);

                    // adds wave top
                    vec4 sceneCol = waterSurface(uv, waterCol);
                    //gl_FragColor = waterCol;
                    gl_FragColor = sceneCol;
                }
            `
        });
        
        const bgMesh = new THREE.Mesh(bgPlane, bgMat);
        bgMesh.renderOrder = -1;
        scene.add(bgMesh); // background water

        // cam
        const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
        cam.position.set(0, 0, 1);
        cam.lookAt(0,0,0);

        const renderer = new THREE.WebGLRenderer({ antialias: true });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        mount.appendChild(renderer.domElement);
        

        // allows content to be resized when window is resized
        const resize = () => {
            const { width, height } = mount.getBoundingClientRect();
            if (width === 0 || height === 0) return;

            renderer.setSize(width, height);
            renderer.getDrawingBufferSize(bgMat.uniforms.u_resolution.value);
        };
        const resizeObserver = new ResizeObserver(resize);
        resizeObserver.observe(mount);
        resize();

        const timer = new THREE.Timer();
        timer.connect(document);

        // animation here
        renderer.setAnimationLoop(() => {
            timer.update();
            // do whatever
            
            bgMat.uniforms.u_time.value = timer.getElapsed();
            renderer.render(scene, cam);
        });

        // cleanup on unmount (removed from dom)
        return () => {
            resizeObserver.disconnect();
            renderer.setAnimationLoop(null);
            renderer.domElement.remove();
            
            renderer.dispose();
            bgPlane.dispose();
            bgMat.dispose();
        }
    }, [])

    return (
        <div ref={mountRef} className="absolute inset-0 z-0" />
    );
}
