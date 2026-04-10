import React, { useState, useEffect } from 'react';
import './App.css';

const App = () => {
  const [predictionDate, setPredictionDate] = useState('');
  const [temperatures, setTemperatures] = useState(Array(96).fill(27));
  const [shopStates, setShopStates] = useState({});
  const [shiftNPDStates, setShiftNPDStates] = useState({});
  const [predictions, setPredictions] = useState(null);
  const [showDataEntry, setShowDataEntry] = useState(false);
  const [loading, setLoading] = useState(false);
  const [selectedShift, setSelectedShift] = useState('all');
  
  // Calendar and training states
  const [currentMonth, setCurrentMonth] = useState(new Date());
  const [trainingData, setTrainingData] = useState({});
  const [selectedDate, setSelectedDate] = useState(null);
  const [uploadedFiles, setUploadedFiles] = useState({});
  const [masterDatabase, setMasterDatabase] = useState([]);
  const [XLSX, setXLSX] = useState(null);

  // Load XLSX library
  useEffect(() => {
    const script = document.createElement('script');
    script.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
    script.async = true;
    script.onload = () => setXLSX(window.XLSX);
    document.body.appendChild(script);
    return () => {
      if (document.body.contains(script)) {
        document.body.removeChild(script);
      }
    };
  }, []);

  // Load master database from backend on mount
  useEffect(() => {
    loadMasterDatabase();
  }, []);

  const loadMasterDatabase = async () => {
    try {
      const response = await fetch('http://localhost:5000/api/training-data');
      if (response.ok) {
        const data = await response.json();
        setMasterDatabase(data.records || []);
        
        // Populate uploadedFiles from master database
        const filesMap = {};
        const uniqueDates = [...new Set(data.records?.map(r => r.Date) || [])];
        uniqueDates.forEach(date => {
          filesMap[date] = { fromDatabase: true };
        });
        setUploadedFiles(filesMap);
      }
    } catch (error) {
      console.log('No existing training data found or server not running');
    }
  };

  const shops = [
    'Body_OPR_1', 'Body_OPR_2', 'Body_OPR_3', 'Paint_1', 'Paint_2',
    'Trim_1', 'Trim_2', 'PWT_1_ENG Assy', 'PWT_1_GB Assy',
    'PWT_2_ENG Assy', 'PWT_2_GB Assy'
  ];

  const timeSlots = [];
  for (let hour = 7; hour < 24; hour++) {
    for (let min = 0; min < 60; min += 15) {
      timeSlots.push(`${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}`);
    }
  }
  for (let hour = 0; hour <= 6; hour++) {
    for (let min = 0; min < 60; min += 15) {
      if (hour === 6 && min > 45) break;
      timeSlots.push(`${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}`);
    }
  }

  useEffect(() => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    setPredictionDate(tomorrow.toISOString().split('T')[0]);

    const initialStates = {};
    const initialNPDStates = {};
    shops.forEach(shop => {
      initialStates[shop] = Array(96).fill(true);
      initialNPDStates[shop] = { 1: false, 2: false, 3: false };
    });
    setShopStates(initialStates);
    setShiftNPDStates(initialNPDStates);
  }, []);

  // Calendar functions
  const getDaysInMonth = (date) => {
    const year = date.getFullYear();
    const month = date.getMonth();
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    const daysInMonth = lastDay.getDate();
    const startingDayOfWeek = firstDay.getDay();
    return { daysInMonth, startingDayOfWeek };
  };

  const formatDateKey = (date) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const handleDateClick = (day) => {
    const clickedDate = new Date(currentMonth.getFullYear(), currentMonth.getMonth(), day);
    const dateKey = formatDateKey(clickedDate);
    
    // Check if date already has data from database
    if (uploadedFiles[dateKey]?.fromDatabase) {
      alert(`📅 ${dateKey} already has data in the master database.\n\nYou cannot upload new data for dates that are already trained.`);
      return;
    }
    
    setSelectedDate(clickedDate);
  };

  const handleFileUpload = (e) => {
    const file = e.target.files[0];
    if (!file || !selectedDate || !XLSX) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const data = new Uint8Array(event.target.result);
        const workbook = XLSX.read(data, { type: 'array' });
        const worksheet = workbook.Sheets[workbook.SheetNames[0]];
        const jsonData = XLSX.utils.sheet_to_json(worksheet);

        // Validate columns
        if (!jsonData.length) {
          alert('❌ Excel file is empty!');
          return;
        }

        const firstRow = jsonData[0];
        if (!('Date' in firstRow) || !('Time' in firstRow) || !('kWh_diff' in firstRow)) {
          alert('❌ Excel must have columns: Date, Time, kWh_diff (exact names, case-sensitive)');
          return;
        }

        // Extract time slot data
        const timeSlotData = jsonData.map(row => ({
          time: row.Time?.toString().trim(),
          kwhDiff: parseFloat(row.kWh_diff) || 0
        }));

        // Validate 96 time slots
        if (timeSlotData.length !== 96) {
          alert(`❌ Invalid data: Found ${timeSlotData.length} rows.\n\nMust have exactly 96 time slots (7:00 AM to 6:45 AM next day).`);
          return;
        }

        const dateKey = formatDateKey(selectedDate);
        
        setUploadedFiles(prev => ({
          ...prev,
          [dateKey]: { data: timeSlotData, fileName: file.name }
        }));

        // Initialize NPD states if not exists
        if (!trainingData[dateKey]) {
          const initialNPD = {};
          shops.forEach(shop => {
            initialNPD[shop] = { 1: false, 2: false, 3: false };
          });
          setTrainingData(prev => ({
            ...prev,
            [dateKey]: { npdStates: initialNPD }
          }));
        }

        alert(`✅ Successfully uploaded data for ${dateKey}\n\n📊 96 time slots validated!\n📁 File: ${file.name}`);
        setSelectedDate(null);
      } catch (error) {
        alert(`❌ Error reading file: ${error.message}`);
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const toggleNPDShift = (dateKey, shop, shift) => {
    setTrainingData(prev => ({
      ...prev,
      [dateKey]: {
        ...prev[dateKey],
        npdStates: {
          ...prev[dateKey].npdStates,
          [shop]: {
            ...prev[dateKey].npdStates[shop],
            [shift]: !prev[dateKey].npdStates[shop][shift]
          }
        }
      }
    }));
  };

  const getDateStatus = (day) => {
    const date = new Date(currentMonth.getFullYear(), currentMonth.getMonth(), day);
    const dateKey = formatDateKey(date);
    
    if (uploadedFiles[dateKey]?.fromDatabase) {
      return 'database';
    } else if (uploadedFiles[dateKey]) {
      return 'uploaded';
    }
    return 'empty';
  };

  const canTrainModel = () => {
    return Object.keys(uploadedFiles).length >= 15;
  };

  const handleTrainModel = async () => {
    if (!canTrainModel()) {
      alert('⚠️ Minimum 15 days required\n\nPlease upload data for at least 15 days before training.');
      return;
    }

    setLoading(true);
    try {
      const newRecords = [];

      // Generate records only for newly uploaded files (not from database)
      Object.keys(uploadedFiles).forEach(dateKey => {
        if (uploadedFiles[dateKey].fromDatabase) {
          return; // Skip dates already in database
        }

        const fileData = uploadedFiles[dateKey].data;
        const npdStates = trainingData[dateKey]?.npdStates || {};

        fileData.forEach((record, slotIdx) => {
          const shopFeatures = {};
          shops.forEach(shop => {
            const shift = slotIdx < 32 ? 1 : slotIdx < 64 ? 2 : 3;
            const isNPD = npdStates[shop]?.[shift] || false;
            shopFeatures[shop] = isNPD ? 0 : 1;
          });

          const shift = slotIdx < 32 ? 1 : slotIdx < 64 ? 2 : 3;

          newRecords.push({
            Date: dateKey,
            Time_Slot: timeSlots[slotIdx],
            Shift: shift,
            Shift_1: shift === 1 ? 1 : 0,
            Shift_2: shift === 2 ? 1 : 0,
            Shift_3: shift === 3 ? 1 : 0,
            ...shopFeatures,
            Temperature: 27,
            kWh_diff: record.kwhDiff
          });
        });
      });

      // Combine master database with new records
      const allRecords = [...masterDatabase, ...newRecords];

      const response = await fetch('http://localhost:5000/api/train', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          trainingData: allRecords,
          newRecordsCount: newRecords.length
        })
      });

      if (response.ok) {
        const result = await response.json();
        
        // Update master database
        setMasterDatabase(allRecords);
        
        // Mark all uploaded files as from database
        const updatedFiles = {};
        Object.keys(uploadedFiles).forEach(key => {
          updatedFiles[key] = { fromDatabase: true };
        });
        setUploadedFiles(updatedFiles);
        
        alert(`✅ Model trained successfully!\n\n📊 Total records: ${allRecords.length}\n➕ New records: ${newRecords.length}\n💾 Previous records: ${masterDatabase.length}\n📈 R² Score: ${result.training_score || 'N/A'}`);
        
        setShowDataEntry(false);
        setTrainingData({});
      } else {
        const error = await response.json();
        alert(`❌ Training failed: ${error.error || 'Unknown error'}`);
      }
    } catch (error) {
      alert('❌ Error: ' + error.message);
    } finally {
      setLoading(false);
    }
  };

  const renderCalendar = () => {
    const { daysInMonth, startingDayOfWeek } = getDaysInMonth(currentMonth);
    const days = [];
    
    for (let i = 0; i < startingDayOfWeek; i++) {
      days.push(<div key={`empty-${i}`} className="calendar-day empty" />);
    }
    
    for (let day = 1; day <= daysInMonth; day++) {
      const status = getDateStatus(day);
      const date = new Date(currentMonth.getFullYear(), currentMonth.getMonth(), day);
      const dateKey = formatDateKey(date);
      const isSelected = selectedDate && formatDateKey(selectedDate) === dateKey;
      
      days.push(
        <div
          key={day}
          className={`calendar-day ${status} ${isSelected ? 'selected' : ''}`}
          onClick={() => handleDateClick(day)}
          title={
            status === 'database' ? 'In Master Database (Cannot modify)' :
            status === 'uploaded' ? 'New Upload (Ready to train)' :
            'Click to select and upload'
          }
        >
          <span className="day-number">{day}</span>
          {status === 'database' && <span className="status-icon">✓</span>}
          {status === 'uploaded' && <span className="status-icon">📁</span>}
        </div>
      );
    }
    
    return days;
  };

  const toggleShopState = (shop, slotIndex) => {
    setShopStates(prev => ({
      ...prev,
      [shop]: prev[shop].map((state, idx) => idx === slotIndex ? !state : state)
    }));
  };

  const markShiftNPD = (shop, shift) => {
    const ranges = { 1: [0, 31], 2: [32, 63], 3: [64, 95] };
    const [start, end] = ranges[shift];
    const newState = !shiftNPDStates[shop][shift];
    
    setShiftNPDStates(prev => ({
      ...prev,
      [shop]: { ...prev[shop], [shift]: newState }
    }));
    
    setShopStates(prev => ({
      ...prev,
      [shop]: prev[shop].map((state, idx) => 
        idx >= start && idx <= end ? !newState : state
      )
    }));
  };

  const handleTemperatureChange = (slotIndex, value) => {
    const temp = parseFloat(value) || 0;
    setTemperatures(prev => prev.map((_, i) => i >= slotIndex ? temp : prev[i]));
  };

  const handlePredict = async () => {
    setLoading(true);
    try {
      const response = await fetch('http://localhost:5000/api/predict', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date: predictionDate,
          temperatures,
          shopStates
        })
      });

      if (response.ok) {
        setPredictions(await response.json());
      } else {
        alert('❌ Prediction failed. Please ensure the model is trained.');
      }
    } catch (error) {
      alert('❌ Error connecting to server. Please check if the backend is running.');
    } finally {
      setLoading(false);
    }
  };

  const downloadExcel = () => {
    if (!predictions) return;
    let csv = 'Date,Time Slot,kWh Consumption (15min)\n';
    predictions.slot_predictions.forEach((pred, idx) => {
      csv += `${predictionDate},${timeSlots[idx]},${pred.toFixed(2)}\n`;
    });
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `energy_predictions_${predictionDate}.csv`;
    link.click();
  };

  const getShiftSlots = () => {
    const ranges = { all: [0, 96], '1': [0, 32], '2': [32, 64], '3': [64, 96] };
    return ranges[selectedShift] || ranges.all;
  };

  const [start, end] = getShiftSlots();
  const visibleTimeSlots = timeSlots.slice(start, end);
  const visibleSlotIndices = Array.from({ length: end - start }, (_, i) => i + start);

  const getShiftTotal = (shiftNum) => {
    if (!predictions) return 0;
    const startIdx = (shiftNum - 1) * 32;
    const endIdx = startIdx + 32;
    return predictions.slot_predictions.slice(startIdx, endIdx).reduce((a, b) => a + b, 0).toFixed(2);
  };

  const handlePreviousMonth = () => {
    const newDate = new Date(currentMonth);
    newDate.setMonth(newDate.getMonth() - 1);
    setCurrentMonth(newDate);
  };

  const handleNextMonth = () => {
    const newDate = new Date(currentMonth);
    newDate.setMonth(newDate.getMonth() + 1);
    setCurrentMonth(newDate);
  };

  const getNewUploadCount = () => {
    return Object.keys(uploadedFiles).filter(key => !uploadedFiles[key].fromDatabase).length;
  };

  const handleRemoveDate = (dateKey) => {
    if (window.confirm(`Remove uploaded data for ${dateKey}?`)) {
      setUploadedFiles(prev => {
        const newFiles = { ...prev };
        delete newFiles[dateKey];
        return newFiles;
      });
      setTrainingData(prev => {
        const newData = { ...prev };
        delete newData[dateKey];
        return newData;
      });
    }
  };

  return (
    <div className="app">
      <nav className="navbar">
        <div className="nav-left">
          <h1>⚡ Energy Forecaster</h1>
          <p>Operational Day Prediction System</p>
        </div>
        <button className="enter-data-btn" onClick={() => setShowDataEntry(!showDataEntry)}>
          📊 Update Training Model
        </button>
      </nav>

      {showDataEntry && (
        <div className="modal-overlay" onClick={() => setShowDataEntry(false)}>
          <div className="modal-content training-modal" onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2>📅 Update Training Model</h2>
              <button className="close-btn" onClick={() => setShowDataEntry(false)}>✕</button>
            </div>
            
            <p className="info-text">
              <strong>Step 1:</strong> Click a date on the calendar below<br/>
              <strong>Step 2:</strong> Upload Excel file for that date (must have: Date, Time, kWh_diff columns with 96 rows)<br/>
              <strong>Step 3:</strong> Mark NPD shifts if applicable<br/>
              <strong>Step 4:</strong> Train model (minimum 15 days required)
            </p>

            <div className="database-info">
              <div className="info-card">
                <span className="info-label">💾 Master Database</span>
                <span className="info-value">{Object.keys(uploadedFiles).filter(k => uploadedFiles[k].fromDatabase).length} days</span>
              </div>
              <div className="info-card">
                <span className="info-label">📁 New Uploads</span>
                <span className="info-value">{getNewUploadCount()} days</span>
              </div>
              <div className="info-card total">
                <span className="info-label">✅ Total Days</span>
                <span className="info-value">{Object.keys(uploadedFiles).length} days</span>
              </div>
            </div>

            <div className="calendar-section">
              <div className="calendar-header">
                <button onClick={handlePreviousMonth}>◀</button>
                <h3>{currentMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</h3>
                <button onClick={handleNextMonth}>▶</button>
              </div>

              <div className="calendar-legend">
                <span><span className="legend-box database"></span> In Master Database</span>
                <span><span className="legend-box uploaded"></span> New Upload</span>
                <span><span className="legend-box empty"></span> Empty (Click to select)</span>
              </div>

              <div className="calendar-grid">
                <div className="calendar-weekday">Sun</div>
                <div className="calendar-weekday">Mon</div>
                <div className="calendar-weekday">Tue</div>
                <div className="calendar-weekday">Wed</div>
                <div className="calendar-weekday">Thu</div>
                <div className="calendar-weekday">Fri</div>
                <div className="calendar-weekday">Sat</div>
                {renderCalendar()}
              </div>
            </div>

            {selectedDate && !uploadedFiles[formatDateKey(selectedDate)] && (
              <div className="date-upload-section">
                <h3>📤 Upload Data for {formatDateKey(selectedDate)}</h3>
                <label className="file-upload-label">
                  <input type="file" accept=".xlsx,.xls" onChange={handleFileUpload} />
                  <div className="file-upload-box">
                    <span className="upload-icon">📁</span>
                    <span className="upload-text">Click to Upload Excel File</span>
                    <span className="upload-hint">Required: Date, Time, kWh_diff (96 rows)</span>
                  </div>
                </label>
                <button className="cancel-select-btn" onClick={() => setSelectedDate(null)}>
                  Cancel Selection
                </button>
              </div>
            )}

            {getNewUploadCount() > 0 && (
              <div className="npd-section">
                <h3>🏭 Mark Non-Production Day (NPD) Shifts</h3>
                <p className="npd-subtitle">Click shift buttons to mark shops as non-operational (Red = NPD, Green = Working)</p>
                
                {Object.keys(uploadedFiles).filter(key => !uploadedFiles[key].fromDatabase).map(dateKey => (
                  <div key={dateKey} className="npd-date-group">
                    <div className="npd-date-header">
                      <h4>📅 {dateKey}</h4>
                      <button className="remove-date-btn" onClick={() => handleRemoveDate(dateKey)}>
                        Remove
                      </button>
                    </div>
                    <div className="training-shops-grid">
                      {shops.map(shop => (
                        <div key={shop} className="training-shop-row">
                          <span className="training-shop-name">{shop}</span>
                          <div className="training-shift-buttons">
                            {[1, 2, 3].map(shift => (
                              <button
                                key={shift}
                                className={`npd-btn ${trainingData[dateKey]?.npdStates?.[shop]?.[shift] ? 'inactive' : 'active'}`}
                                onClick={() => toggleNPDShift(dateKey, shop, shift)}
                              >
                                Shift {shift}
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="modal-actions">
              <button
                onClick={handleTrainModel}
                disabled={!canTrainModel() || loading}
                className="train-btn"
              >
                {loading ? '⏳ Training Model...' : `🚀 Train Model (${Object.keys(uploadedFiles).length}/15 days)`}
              </button>
              <button onClick={() => setShowDataEntry(false)} className="cancel-btn">
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="container">
        <div className="date-section">
          <h2>📅 Select Prediction Date</h2>
          <input type="date" value={predictionDate} onChange={e => setPredictionDate(e.target.value)} />
          <p className="date-range">Prediction: {predictionDate} (07:00 AM — 06:45 AM next day)</p>
        </div>

        <div className="config-section">
          <div className="section-header">
            <h2>🏭 Shop Configuration & Temperature</h2>
            <div className="shift-buttons">
              {['all', '1', '2', '3'].map(s => (
                <button
                  key={s}
                  className={`shift-btn ${selectedShift === s ? 'active' : ''}`}
                  onClick={() => setSelectedShift(s)}
                >
                  {s === 'all' ? 'All Shifts' : `Shift ${s}`}
                </button>
              ))}
            </div>
          </div>
          <div className="table-wrapper">
            <table className="config-table">
              <thead>
                <tr>
                  <th className="sticky-col">Shop / Time</th>
                  {visibleTimeSlots.map((slot, idx) => <th key={idx}>{slot}</th>)}
                </tr>
              </thead>
              <tbody>
                {shops.map(shop => (
                  <tr key={shop}>
                    <td className="sticky-col">
                      <div className="shop-cell">
                        <span>{shop}</span>
                        <div className="shift-npd-buttons">
                          {[1, 2, 3].map(shift => (
                            <button
                              key={shift}
                              className={`npd-btn ${shiftNPDStates[shop]?.[shift] ? 'inactive' : 'active'}`}
                              onClick={() => markShiftNPD(shop, shift)}
                            >
                              S{shift}
                            </button>
                          ))}
                        </div>
                      </div>
                    </td>
                    {visibleSlotIndices.map(idx => (
                      <td key={idx} className="slot-cell">
                        <div
                          className={`status-box ${shopStates[shop]?.[idx] ? 'working' : 'npd'}`}
                          onClick={() => toggleShopState(shop, idx)}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
                <tr className="temp-row">
                  <td className="sticky-col">🌡️ Temperature (°C)</td>
                  {visibleSlotIndices.map(idx => (
                    <td key={idx} className="temp-cell">
                      <input
                        type="number"
                        value={temperatures[idx]}
                        onChange={e => handleTemperatureChange(idx, e.target.value)}
                        className="temp-input"
                      />
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <button className="predict-btn" onClick={handlePredict} disabled={loading}>
          {loading ? '⏳ Predicting...' : '🔮 Predict Energy Consumption'}
        </button>

        {predictions && (
          <div className="results-section">
            <h2>📊 Energy Consumption Predictions</h2>
            <div className="predictions-grid">
              {[1, 2, 3].map(s => (
                <div key={s} className="prediction-card">
                  <h3>Shift {s}</h3>
                  <p className="prediction-value">{getShiftTotal(s)} kWh</p>
                  <p className="time-range">
                    {s === 1 ? '07:00 - 15:00' : s === 2 ? '15:00 - 23:00' : '23:00 - 07:00'}
                  </p>
                </div>
              ))}
              <div className="prediction-card total">
                <h3>Total Day</h3>
                <p className="prediction-value">{predictions.total_consumption.toFixed(2)} kWh</p>
                <p className="time-range">Full 24 hours</p>
              </div>
            </div>

            <div className="slot-predictions">
              <div className="predictions-header">
                <h3>15-Minute Slot Predictions</h3>
                <button className="download-btn" onClick={downloadExcel}>📥 Download CSV</button>
              </div>
              <div className="table-wrapper">
                <table className="predictions-table">
                  <thead>
                    <tr><th>Date</th><th>Time</th><th>kWh</th></tr>
                  </thead>
                  <tbody>
                    {predictions.slot_predictions.map((pred, idx) => (
                      <tr key={idx}>
                        <td>{predictionDate}</td>
                        <td>{timeSlots[idx]}</td>
                        <td className="value-cell">{pred.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default App;