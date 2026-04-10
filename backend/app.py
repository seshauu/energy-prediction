from flask import Flask, request, jsonify, send_file
from flask_cors import CORS
import numpy as np
import pandas as pd
from datetime import datetime
import pickle
import os
import traceback

app = Flask(__name__)
CORS(app)

# Paths
MODEL_PATH = 'model/final_random_forest_energy_model.pkl'
MASTER_EXCEL_PATH = 'model\energy_with_temperature_final_totrain1.xlsx'
model = None

# Shop names
SHOPS = [
    'Body_OPR_1', 'Body_OPR_2', 'Body_OPR_3', 'Paint_1', 'Paint_2',
    'Trim_1', 'Trim_2', 'PWT_1_ENG Assy', 'PWT_1_GB Assy',
    'PWT_2_ENG Assy', 'PWT_2_GB Assy'
]

def load_model():
    """Load the trained model"""
    global model
    try:
        if os.path.exists(MODEL_PATH):
            try:
                with open(MODEL_PATH, 'rb') as f:
                    model = pickle.load(f)
                print(f"✓ Model loaded successfully from {MODEL_PATH}")
            except Exception as e1:
                try:
                    with open(MODEL_PATH, 'rb') as f:
                        model = pickle.load(f, encoding='latin1')
                    print(f"✓ Model loaded (latin1 encoding)")
                except Exception as e2:
                    try:
                        import joblib
                        model = joblib.load(MODEL_PATH)
                        print(f"✓ Model loaded (joblib)")
                    except Exception as e3:
                        print(f"✗ All model loading methods failed")
                        print(f"  Standard pickle: {e1}")
                        print(f"  Latin1: {e2}")
                        print(f"  Joblib: {e3}")
                        return False
            
            if hasattr(model, 'feature_names_in_'):
                print(f"  Features: {len(model.feature_names_in_)}")
            return True
        else:
            print(f"ℹ Model file not found: {MODEL_PATH}")
            return False
    except Exception as e:
        print(f"✗ Error loading model: {e}")
        traceback.print_exc()
        return False

def load_master_excel():
    """Load the master Excel training file"""
    try:
        if os.path.exists(MASTER_EXCEL_PATH):
            df = pd.read_excel(MASTER_EXCEL_PATH)
            print(f"✓ Loaded master Excel with {len(df.columns)} columns")
            return df
        else:
            print("ℹ No existing master Excel file")
            return None
    except Exception as e:
        print(f"✗ Error loading master Excel: {e}")
        return None

def get_existing_dates():
    """Get list of dates already in master Excel"""
    df = load_master_excel()
    if df is not None:
        # Get date columns (exclude Time and standard columns)
        date_cols = [col for col in df.columns if col not in ['Time'] and '-' in str(col)]
        return date_cols
    return []

def create_features(pred_date, slot_index, temperature, shop_states):
    """Create feature vector for prediction"""
    # Determine shift based on slot index
    if slot_index < 32:
        shift = 1
    elif slot_index < 64:
        shift = 2
    else:
        shift = 3
    
    # Date features
    day_of_week = pred_date.weekday()
    is_weekend = 1 if day_of_week >= 5 else 0
    day_index = pred_date.timetuple().tm_yday
    is_holiday = 0
    
    # Shop features in exact order
    shop_feature_order = [
        'Body_OPR_1', 'Paint_1', 'Trim_1', 'PWT_1_ENG Assy', 'PWT_1_GB Assy',
        'PWT_2_ENG Assy', 'PWT_2_GB Assy', 'Body_OPR_2', 'Body_OPR_3', 
        'Paint_2', 'Trim_2'
    ]
    
    shop_values = []
    for shop_name in shop_feature_order:
        if shop_name in shop_states:
            shop_values.append(1 if shop_states[shop_name][slot_index] else 0)
        else:
            shop_values.append(1)
    
    # Create feature vector
    features = shop_values + [
        slot_index, shift, day_index, is_weekend, is_holiday, temperature
    ]
    
    return features

@app.route('/api/model-status', methods=['GET'])
def get_model_status():
    """Get current model and data status"""
    try:
        existing_dates = get_existing_dates()
        model_exists = os.path.exists(MODEL_PATH)
        
        return jsonify({
            'success': True,
            'trained': model_exists and model is not None,
            'totalDays': len(existing_dates),
            'existingDates': existing_dates
        })
    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/train-excel', methods=['POST'])
def train_model_excel():
    """Train model and update master Excel file"""
    try:
        data = request.json
        new_dates_data = data.get('newDatesData', {})
        
        if not new_dates_data:
            return jsonify({'success': False, 'error': 'No new data provided'}), 400
        
        print(f"\n{'='*60}")
        print(f"Training Model with Excel Master Database")
        print(f"{'='*60}")
        print(f"New dates to add: {len(new_dates_data)}")
        
        # Load or create master Excel
        master_df = load_master_excel()
        
        if master_df is None:
            # Create new master Excel with Time column
            time_slots = []
            for hour in range(7, 24):
                for minute in [0, 15, 30, 45]:
                    time_slots.append(f"{hour:02d}:{minute:02d}")
            for hour in range(0, 7):
                for minute in [0, 15, 30, 45]:
                    if hour == 6 and minute == 45:
                        time_slots.append(f"{hour:02d}:{minute:02d}")
                        break
                    time_slots.append(f"{hour:02d}:{minute:02d}")
            
            master_df = pd.DataFrame({'Time': time_slots[:96]})
            print("✓ Created new master Excel template")
        
        # Add new date columns
        for date_key, date_data in new_dates_data.items():
            if date_key not in master_df.columns:
                master_df[date_key] = date_data['kwhValues']
                print(f"  Added column: {date_key}")
        
        # Save updated master Excel
        os.makedirs('model', exist_ok=True)
        master_df.to_excel(MASTER_EXCEL_PATH, index=False)
        print(f"✓ Master Excel saved: {MASTER_EXCEL_PATH}")
        print(f"  Total columns: {len(master_df.columns)}")
        print(f"  Total dates: {len(master_df.columns) - 1}")
        
        # Prepare training data from master Excel
        training_records = []
        date_columns = [col for col in master_df.columns if col != 'Time']
        
        print(f"\nPreparing training data from {len(date_columns)} dates...")
        
        for date_col in date_columns:
            date_obj = datetime.strptime(date_col, '%Y-%m-%d')
            
            # Get NPD states for this date (from new data if available)
            npd_states = {}
            if date_col in new_dates_data:
                npd_states = new_dates_data[date_col].get('npdStates', {})
            
            for slot_idx in range(96):
                kwh_value = master_df.iloc[slot_idx][date_col]
                
                # Determine shift
                if slot_idx < 32:
                    shift = 1
                elif slot_idx < 64:
                    shift = 2
                else:
                    shift = 3
                
                # Date features
                day_of_week = date_obj.weekday()
                is_weekend = 1 if day_of_week >= 5 else 0
                day_index = date_obj.timetuple().tm_yday
                is_holiday = 0
                
                # Shop features
                shop_feature_order = [
                    'Body_OPR_1', 'Paint_1', 'Trim_1', 'PWT_1_ENG Assy', 'PWT_1_GB Assy',
                    'PWT_2_ENG Assy', 'PWT_2_GB Assy', 'Body_OPR_2', 'Body_OPR_3', 
                    'Paint_2', 'Trim_2'
                ]
                
                shop_values = {}
                for shop in shop_feature_order:
                    # Check if shop was NPD for this shift
                    is_npd = False
                    if shop in npd_states:
                        is_npd = npd_states[shop].get(shift, False)
                    shop_values[shop] = 0 if is_npd else 1
                
                record = {
                    'Date': date_col,
                    'Time_Slot': master_df.iloc[slot_idx]['Time'],
                    'TimeSlot': slot_idx,
                    'SHIFT': shift,
                    'Day_Index': day_index,
                    'Is_Weekend': is_weekend,
                    'Is_Holiday': is_holiday,
                    'Temperature': 27,
                    'kWh_diff': kwh_value,
                    **shop_values
                }
                
                training_records.append(record)
        
        # Convert to DataFrame
        df = pd.DataFrame(training_records)
        print(f"✓ Created training DataFrame: {df.shape}")
        
        # Define features
        feature_columns = [
            'Body_OPR_1', 'Paint_1', 'Trim_1', 'PWT_1_ENG Assy', 'PWT_1_GB Assy',
            'PWT_2_ENG Assy', 'PWT_2_GB Assy', 'Body_OPR_2', 'Body_OPR_3', 
            'Paint_2', 'Trim_2', 'TimeSlot', 'SHIFT', 'Day_Index', 
            'Is_Weekend', 'Is_Holiday', 'Temperature'
        ]
        
        X = df[feature_columns]
        y = df['kWh_diff']
        
        print(f"\nTraining features: {X.shape}")
        print(f"Target range: {y.min():.2f} to {y.max():.2f}")
        
        # Train model
        from sklearn.ensemble import RandomForestRegressor
        from sklearn.pipeline import Pipeline
        from sklearn.impute import SimpleImputer
        
        global model
        
        model = Pipeline([
            ('imputer', SimpleImputer(strategy='mean')),
            ('regressor', RandomForestRegressor(
                n_estimators=100,
                max_depth=20,
                min_samples_split=5,
                min_samples_leaf=2,
                random_state=42,
                n_jobs=-1
            ))
        ])
        
        model.fit(X, y)
        
        # Save model
        with open(MODEL_PATH, 'wb') as f:
            pickle.dump(model, f)
        
        score = model.score(X, y)
        
        print(f"\n✓ Model trained successfully")
        print(f"  Training R² score: {score:.4f}")
        print(f"  Model saved: {MODEL_PATH}")
        print(f"{'='*60}\n")
        
        return jsonify({
            'success': True,
            'message': 'Model trained and Excel updated',
            'totalDays': len(date_columns),
            'newDaysAdded': len(new_dates_data),
            'trainingScore': round(score, 4),
            'totalRecords': len(training_records)
        })
        
    except Exception as e:
        print(f"✗ Training error: {e}")
        traceback.print_exc()
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/download-master-excel', methods=['GET'])
def download_master_excel():
    """Download the master Excel file"""
    try:
        if os.path.exists(MASTER_EXCEL_PATH):
            return send_file(
                MASTER_EXCEL_PATH,
                mimetype='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                as_attachment=True,
                download_name='energy_master_training_data.xlsx'
            )
        else:
            return jsonify({'success': False, 'error': 'Master Excel file not found'}), 404
    except Exception as e:
        print(f"Error downloading Excel: {e}")
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/predict', methods=['POST'])
def predict():
    """Make energy predictions"""
    try:
        data = request.json
        prediction_date = data.get('date')
        temperatures = data.get('temperatures', [27] * 96)
        shop_states = data.get('shopStates', {})
        
        if not prediction_date:
            return jsonify({'success': False, 'error': 'Prediction date required'}), 400
        
        if model is None:
            return jsonify({'success': False, 'error': 'Model not trained yet'}), 400
        
        pred_date = datetime.strptime(prediction_date, '%Y-%m-%d')
        predictions = []
        
        for slot in range(96):
            try:
                temperature = temperatures[slot] if slot < len(temperatures) else 27
                features = create_features(pred_date, slot, temperature, shop_states)
                X = np.array(features).reshape(1, -1)
                
                feature_names = [
                    'Body_OPR_1', 'Paint_1', 'Trim_1', 'PWT_1_ENG Assy', 'PWT_1_GB Assy',
                    'PWT_2_ENG Assy', 'PWT_2_GB Assy', 'Body_OPR_2', 'Body_OPR_3', 
                    'Paint_2', 'Trim_2', 'TimeSlot', 'SHIFT', 'Day_Index', 
                    'Is_Weekend', 'Is_Holiday', 'Temperature'
                ]
                X_df = pd.DataFrame(X, columns=feature_names)
                
                pred = model.predict(X_df)[0]
                pred = max(0, min(pred, 10000))
                predictions.append(float(pred))
                
            except Exception as e:
                print(f"Error predicting slot {slot}: {e}")
                predictions.append(predictions[-1] if predictions else 100.0)
        
        shift1_total = sum(predictions[0:32])
        shift2_total = sum(predictions[32:64])
        shift3_total = sum(predictions[64:96])
        total_consumption = sum(predictions)
        
        return jsonify({
            'success': True,
            'slot_predictions': predictions,
            'shift1_total': round(shift1_total, 2),
            'shift2_total': round(shift2_total, 2),
            'shift3_total': round(shift3_total, 2),
            'total_consumption': round(total_consumption, 2),
            'date': prediction_date
        })
        
    except Exception as e:
        print(f"Prediction error: {e}")
        traceback.print_exc()
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/health', methods=['GET'])
def health_check():
    """Health check endpoint"""
    existing_dates = get_existing_dates()
    return jsonify({
        'status': 'healthy',
        'model_loaded': model is not None,
        'model_type': type(model).__name__ if model else None,
        'training_days': len(existing_dates),
        'master_excel_exists': os.path.exists(MASTER_EXCEL_PATH)
    })

# Load model on startup
load_model()

if __name__ == '__main__':
    print("="*60)
    print("Energy Forecaster API Server")
    print("Excel Master Database Mode")
    print("="*60)
    
    if os.path.exists(MASTER_EXCEL_PATH):
        dates = get_existing_dates()
        print(f"✓ Master Excel found: {len(dates)} training days")
    else:
        print("ℹ No master Excel found - will create on first training")
    
    print("="*60)
    app.run(debug=True, port=5000, host='0.0.0.0')