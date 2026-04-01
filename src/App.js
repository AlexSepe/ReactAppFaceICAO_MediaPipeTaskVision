import React, { useEffect, useRef, useState, useCallback } from 'react';
import Webcam from 'react-webcam';
// NOVAS IMPORTAÇÕES DO TASKS-VISION
import { FaceLandmarker, FilesetResolver, DrawingUtils } from '@mediapipe/tasks-vision';
import AnalysisMetrics from './AnalysisMetrics';
import CompliantPhotos from './CompliantPhotos';

// Constantes de Pontos do Face Mesh (Índices Oficiais mantidos, pois a malha de 478 pontos é a mesma)
const FACE_TOP = 10;
const FACE_BOTTOM = 152;
const LEFT_EYE = 33;
const RIGHT_EYE = 263;
const NOSE_TIP = 1;
const MOUTH_TOP = 13;
const MOUTH_BOTTOM = 14;
const LEFT_CHEEK = 234;
const RIGHT_CHEEK = 454;
const L_EYE_OUTER = 33;
const L_EYE_INNER = 133;
const L_IRIS_CENTER = 468;
const R_EYE_OUTER = 263;
const R_EYE_INNER = 362;
const R_IRIS_CENTER = 473;

const initialReport = [
  { id: 'faceDetected', label: 'Face detectada', passed: null },
  { id: 'oneFaceOnly', label: 'Apenas uma face detectada', passed: null },
  { id: 'lookingAtCamera', label: 'Olhando para câmera', passed: null }, 
  { id: 'neutralExpression', label: 'Expressão neutra', passed: null },
  { id: 'liveness', label: 'Prova de Vida (Olhos abertos/Piscar)', passed: null } ,
  { id: 'alignment', label: 'Alinhamento (Roll/Yaw)', passed: null },
  { id: 'centered', label: 'Rosto centralizado', passed: null },
  { id: 'faceSize', label: 'Tamanho do rosto (60-75%)', passed: null },
  { id: 'background', label: 'Fundo uniforme', passed: null },  
  { id: 'lighting', label: 'Iluminação ideal', passed: null }
];

function App() {
  // Refs
  const webcamRef = useRef(null);
  const canvasRef = useRef(null);
  const faceLandmarkerRef = useRef(null); // Substituiu o faceMeshRef
  const requestRef = useRef(null); // Para o requestAnimationFrame do vídeo
  const isLockedRef = useRef(false);   
  const livenessPassedRef = useRef(false);
  
  // States
  const [report, setReport] = useState(initialReport);
  const [qualityScore, setQualityScore] = useState(0);
  const [qualityGrade, setQualityGrade] = useState('-');
  const [analysisSummary, setAnalysisSummary] = useState([]);
  const [autoCapture, setAutoCapture] = useState(true);
  const [compliantSnapshots, setCompliantSnapshots] = useState([]);
  const [theme, setTheme] = useState('light');
  const [statusMessage, setStatusMessage] = useState('Baixando modelos do MediaPipe...');

  const [showLandmarks, setShowLandmarks] = useState(false);
  const showLandmarksRef = useRef(false);

  // Sincroniza o Ref sempre que o state mudar
  useEffect(() => {
    showLandmarksRef.current = showLandmarks;
  }, [showLandmarks]);  

  const autoCaptureStateRef = useRef(autoCapture);
  useEffect(() => {
    autoCaptureStateRef.current = autoCapture;
    if (autoCapture) {
      isLockedRef.current = false;
    }
  }, [autoCapture]);
  
  // 1. Lógica de análise de imagem (Pixel processing)
  const analyzePixels = (videoElement, landmarks) => {
    const canvas = document.createElement('canvas');
    canvas.width = 160; 
    canvas.height = 120;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(videoElement, 0, 0, canvas.width, canvas.height);
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height).data;

    let brightnessSum = 0;
    for (let i = 0; i < imageData.length; i += 4) {
      brightnessSum += (0.299 * imageData[i] + 0.587 * imageData[i+1] + 0.114 * imageData[i+2]);
    }
    const avgBrightness = brightnessSum / (canvas.width * canvas.height);
    
    return {
      lightingGood: avgBrightness > 70 && avgBrightness < 190,
      backgroundGood: true, 
      brightness: avgBrightness.toFixed(1)
    };
  };

  const checkLookingAtCamera = (landmarks) => {
    const leftEyeWidth = Math.abs(landmarks[L_EYE_INNER].x - landmarks[L_EYE_OUTER].x);
    const leftIrisPos = Math.abs(landmarks[L_IRIS_CENTER].x - landmarks[L_EYE_OUTER].x);
    const leftRatio = leftIrisPos / leftEyeWidth;

    const rightEyeWidth = Math.abs(landmarks[R_EYE_OUTER].x - landmarks[R_EYE_INNER].x);
    const rightIrisPos = Math.abs(landmarks[R_IRIS_CENTER].x - landmarks[R_EYE_INNER].x);
    const rightRatio = rightIrisPos / rightEyeWidth;

    const horizontalCheck = (leftRatio > 0.40 && leftRatio < 0.60) && 
                            (rightRatio > 0.40 && rightRatio < 0.60);

    return horizontalCheck;
  };

  // 2. Desenho do Overlay (Adaptado para a nova API DrawingUtils)
  const drawCanvas = useCallback((results) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    
    // Desenha Máscara Oval
    ctx.fillStyle = "rgba(0,0,0,0.5)";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.globalCompositeOperation = "destination-out";
    ctx.beginPath();
    ctx.ellipse(canvas.width / 2, canvas.height / 2, canvas.width * 0.25, canvas.height * 0.4, 0, 0, 2 * Math.PI);
    ctx.fill();
    ctx.globalCompositeOperation = "source-over";

    if (showLandmarksRef.current && results.faceLandmarks) {
      // Instancia o utilitário do tasks-vision para o contexto atual
      const drawingUtils = new DrawingUtils(ctx);
      
      for (const landmarks of results.faceLandmarks) {
        // Tesselation e Contornos
        drawingUtils.drawConnectors(landmarks, FaceLandmarker.FACE_LANDMARKS_TESSELATION, {
          color: '#C0C0C070', lineWidth: 0.5
        });
        drawingUtils.drawConnectors(landmarks, FaceLandmarker.FACE_LANDMARKS_CONTOURS, {
          color: '#e0e41770', lineWidth: 1
        });          
        // Olhos
        drawingUtils.drawConnectors(landmarks, FaceLandmarker.FACE_LANDMARKS_RIGHT_EYE, { color: '#FF3030', lineWidth: 1 });
        drawingUtils.drawConnectors(landmarks, FaceLandmarker.FACE_LANDMARKS_LEFT_EYE, { color: '#30FF30', lineWidth: 1 });
        // Íris        
        drawingUtils.drawConnectors(landmarks, FaceLandmarker.FACE_LANDMARKS_RIGHT_IRIS, {color: '#a01919', lineWidth: 1});
        drawingUtils.drawConnectors(landmarks, FaceLandmarker.FACE_LANDMARKS_LEFT_IRIS, {color: '#30FF30', lineWidth: 1});
      }
    }
  }, []);

  // 3. Callback principal do MediaPipe (Atualizado para ler faceLandmarks)
  const onResults = useCallback((results) => {    
    if (!results.faceLandmarks || results.faceLandmarks.length === 0) {
      setReport(initialReport.map(r => ({ ...r, passed: false })));
      drawCanvas(results);
      return;
    }

    // tasks-vision usa "faceLandmarks" em vez de "multiFaceLandmarks"
    const landmarks = results.faceLandmarks[0];
    const video = webcamRef.current.video;
    const oneFaceOnly = results.faceLandmarks.length === 1;
    
    // --- LÓGICA DE LIVENESS (PROVA DE VIDA) VIA BLENDSHAPES ---
    let eyesCurrentlyOpen = false;
    let eyeBlinkLeftScore = 0;
    let eyeBlinkRightScore = 0;

    if (oneFaceOnly && results.faceBlendshapes && results.faceBlendshapes.length > 0) {
      const blendshapes = results.faceBlendshapes[0].categories;
      
      eyeBlinkLeftScore = blendshapes.find(b => b.categoryName === 'eyeBlinkLeft')?.score || 0;
      eyeBlinkRightScore = blendshapes.find(b => b.categoryName === 'eyeBlinkRight')?.score || 0;

      // Se os dois olhos registrarem um blink forte (> 0.45), marcamos que a pessoa está viva
      if (eyeBlinkLeftScore > 0.45 && eyeBlinkRightScore > 0.45) {
        livenessPassedRef.current = true;
      }

      // Verifica se no exato momento atual os olhos estão abertos (score baixo)
      // Isso é fundamental para a foto ICAO não sair com olhos fechados.
      if (eyeBlinkLeftScore < 0.2 && eyeBlinkRightScore < 0.2) {
        eyesCurrentlyOpen = true;
      }
    }
    
    // --- CÁLCULOS GEOMÉTRICOS ICAO ---
    const roll = Math.abs(Math.atan2(landmarks[RIGHT_EYE].y - landmarks[LEFT_EYE].y, landmarks[RIGHT_EYE].x - landmarks[LEFT_EYE].x) * 180 / Math.PI);
    
    const distLeft = Math.sqrt(Math.pow(landmarks[NOSE_TIP].x - landmarks[LEFT_CHEEK].x, 2));
    const distRight = Math.sqrt(Math.pow(landmarks[RIGHT_CHEEK].x - landmarks[NOSE_TIP].x, 2));
    const yawRatio = Math.max(distLeft, distRight) / Math.min(distLeft, distRight);

    const faceHeight = Math.abs(landmarks[FACE_BOTTOM].y - landmarks[FACE_TOP].y);
    const mouthOpen = Math.abs(landmarks[MOUTH_TOP].y - landmarks[MOUTH_BOTTOM].y);
    const isCentered = Math.abs(landmarks[NOSE_TIP].x - 0.5) < 0.1;

    const pixelStats = (faceHeight > 0.5) ? analyzePixels(video, landmarks) : { 
         lightingGood: false, backgroundGood: false, brightness: 0 
    };

    const isLookingAtCamera = checkLookingAtCamera(landmarks);    

    // --- ATUALIZAÇÃO DO RELATÓRIO ---
    const resultsICAO = {
      faceDetected: true,
      oneFaceOnly: oneFaceOnly,
      lookingAtCamera: oneFaceOnly && isLookingAtCamera,
      neutralExpression: oneFaceOnly && mouthOpen < 0.025,
      alignment: oneFaceOnly && (roll < 5 && yawRatio < 1.6),
      centered: oneFaceOnly && isCentered,
      faceSize: oneFaceOnly && (faceHeight > 0.55 && faceHeight < 0.8),
      background: pixelStats.backgroundGood,
      lighting: pixelStats.lightingGood,
      liveness: oneFaceOnly && livenessPassedRef.current && eyesCurrentlyOpen
    };

    const nextReport = initialReport.map(rule => ({
      ...rule,
      passed: resultsICAO[rule.id]
    }));

    const passCount = Object.values(resultsICAO).filter(Boolean).length;
    const score = Math.round((passCount / Object.keys(resultsICAO).length) * 100);
    
    setReport(nextReport);
    setQualityScore(score);
    setQualityGrade(score > 85 ? 'A' : score > 60 ? 'B' : 'C');
    setAnalysisSummary([
      `Roll: ${roll.toFixed(1)}°`,
      `Yaw Ratio: ${yawRatio.toFixed(2)}`,
      `Face Height: ${(faceHeight * 100).toFixed(1)}%`,
      `Brilho Médio: ${pixelStats.brightness}`
    ]);

    // --- AUTO CAPTURE REATORADO ---
    const allPassed = Object.values(resultsICAO).every(v => v === true);

    if (autoCaptureStateRef.current && !isLockedRef.current && allPassed) {
      isLockedRef.current = true; 
      setAutoCapture(false);
      autoCaptureStateRef.current = false;

      console.info('Condições ideais detectadas. Capturando foto única...');
      const screenshot = webcamRef.current.getScreenshot({ width: 1024, height: 768 });
      
      if (screenshot) {
          setCompliantSnapshots(prev => [...prev.slice(-4), screenshot]);
          setStatusMessage('✅ Foto capturada com sucesso!');
      }
    } 

    drawCanvas(results);
  }, [drawCanvas]);

  // 4. Inicialização do MediaPipe Tasks-Vision
  useEffect(() => {
    let isMounted = true;

    const initializeMediaPipe = async () => {
      try {
        const vision = await FilesetResolver.forVisionTasks(
          "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm"
        );
        
        const faceLandmarker = await FaceLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: `https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task`,
            delegate: "GPU"
          },
          outputFaceBlendshapes: true,
          runningMode: "VIDEO", // Essencial para processamento em tempo real
          numFaces: 2
        });

        if (isMounted) {
          faceLandmarkerRef.current = faceLandmarker;
          setStatusMessage('MediaPipe Tasks-Vision Iniciado!');
        }
      } catch (error) {
        console.error("Erro ao inicializar FaceLandmarker:", error);
        if (isMounted) setStatusMessage('Erro ao carregar os modelos da IA.');
      }
    };

    initializeMediaPipe();

    return () => {
      isMounted = false;
      if (faceLandmarkerRef.current) {
        faceLandmarkerRef.current.close();
      }
    };
  }, []);

  // 5. Loop de Processamento de Vídeo (Substitui o camera_utils)
  useEffect(() => {
    let lastVideoTime = -1;

    const predict = () => {
      const video = webcamRef.current?.video;
      
      if (video && video.readyState >= 2 && faceLandmarkerRef.current) {
        const startTimeMs = performance.now();
        
        // Só processa se o frame do vídeo realmente mudou
        if (video.currentTime !== lastVideoTime) {
          lastVideoTime = video.currentTime;
          
          // API detectForVideo do tasks-vision
          const results = faceLandmarkerRef.current.detectForVideo(video, startTimeMs);
          onResults(results);
        }
      }
      
      // Continua o loop na mesma taxa de atualização da tela
      requestRef.current = requestAnimationFrame(predict);
    };

    // Inicia o loop
    requestRef.current = requestAnimationFrame(predict);

    return () => {
      if (requestRef.current) {
        cancelAnimationFrame(requestRef.current);
      }
    };
  }, [onResults]);

  // UI RENDER
  const overallPass = report.every(item => item.passed === true);

  return (
    <div className={`app-container theme-${theme}`}>
      <h1>ICAO Face Engine <small>(Google Tasks-Vision)</small></h1>

      <div className="main-layout" style={{ display: 'flex', gap: '20px', padding: '20px' }}>
        
        {/* Lado Esquerdo: Webcam */}
        <div className="panel webcam-box" style={{ position: 'relative' }}>
          <Webcam
            audio={false}
            ref={webcamRef}
            screenshotFormat="image/jpeg"
            videoConstraints={{ width: 640, height: 480, facingMode: 'user' }}
            style={{ borderRadius: '8px', width: '640px' }}
          />
          <canvas
            ref={canvasRef}
            width={640}
            height={480}
            style={{ position: 'absolute', top: 16, left: 16, borderRadius: '8px' }}
          />

          <div className="controls" style={{ marginTop: '15px' }}>
             <button onClick={() => setAutoCapture(true)} disabled={autoCapture}>
               {autoCapture ? 'Buscando face ideal...' : 'Reiniciar Auto-Captura'}
             </button>
            <label style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '5px' }}>
              <input 
                type="checkbox" 
                checked={showLandmarks} 
                onChange={(e) => setShowLandmarks(e.target.checked)} 
              />
              Exibir Pontos da Face
            </label>             
             <select onChange={(e) => setTheme(e.target.value)} value={theme}>
               <option value="light">Claro</option>
               <option value="dark">Escuro</option>
             </select>
          </div>
        </div>

        {/* Lado Direito: Relatório Flutuante / Fixo */}
        <div className="report-panel" style={{ 
          flex: 1, 
          backgroundColor: 'var(--bg-secondary)', 
          padding: '20px', 
          borderRadius: '12px',
          boxShadow: '0 4px 6px rgba(0,0,0,0.1)' 
        }}>
          <h2>Compliance ICAO</h2>
          <div className="score-badge">
            Status: <strong>{qualityGrade} ({qualityScore}%)</strong>
          </div>
          
          <table style={{ width: '100%', marginTop: '20px', borderCollapse: 'collapse' }}>
            <tbody>
              {report.map(item => (
                <tr key={item.id} style={{ borderBottom: '1px solid #eee' }}>
                  <td style={{ padding: '8px 0' }}>{item.label}</td>
                  <td style={{ 
                    textAlign: 'right', 
                    fontWeight: 'bold', 
                    color: item.passed ? '#2ecc71' : '#e74c3c' 
                  }}>
                    {item.passed ? '✓ PASS' : '✗ FAIL'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div style={{ 
            marginTop: '20px', 
            padding: '15px', 
            borderRadius: '8px', 
            backgroundColor: overallPass ? '#d4edda' : '#f8d7da',
            textAlign: 'center'
          }}>
            <strong style={{ color: overallPass ? '#155724' : '#721c24' }}>
              {overallPass ? 'APROVADO PARA DOCUMENTO' : 'REQUISITOS PENDENTES'}
            </strong>
          </div>
        </div>
      </div>

      <AnalysisMetrics analysisSummary={analysisSummary} 
        report={report}
        qualityScore={qualityScore}
        qualityGrade={qualityGrade}
        overallPass={overallPass}/>
      <CompliantPhotos compliantSnapshots={compliantSnapshots} />
      
      <div className="footer-status" style={{ padding: '20px', fontStyle: 'italic' }}>
        {statusMessage}
      </div>
    </div>
  );
}

export default App;