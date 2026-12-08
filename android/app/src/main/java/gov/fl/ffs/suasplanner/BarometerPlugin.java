package gov.fl.ffs.suasplanner;

import android.content.Context;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.Handler;
import android.os.Looper;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Reads the phone or tablet pressure sensor (barometer) for the altimeter tool.
 *
 * read() listens for about two seconds, averages the samples, stops listening and
 * returns { available, hPa, samples, accuracy, sensor }. Pressure is station pressure
 * at the device (not corrected to sea level). Devices without a barometer return
 * available: false. No permission is needed for this sensor.
 */
@CapacitorPlugin(name = "Barometer")
public class BarometerPlugin extends Plugin {

    private static final int DEFAULT_MS = 2000;
    private static final int MAX_MS = 10000;

    private SensorManager sensors() {
        return (SensorManager) getContext().getSystemService(Context.SENSOR_SERVICE);
    }

    @PluginMethod
    public void isAvailable(PluginCall call) {
        SensorManager sm = sensors();
        Sensor s = sm == null ? null : sm.getDefaultSensor(Sensor.TYPE_PRESSURE);
        JSObject ret = new JSObject();
        ret.put("available", s != null);
        if (s != null) ret.put("sensor", s.getVendor() + " " + s.getName());
        call.resolve(ret);
    }

    @PluginMethod
    public void read(PluginCall call) {
        SensorManager sm = sensors();
        Sensor s = sm == null ? null : sm.getDefaultSensor(Sensor.TYPE_PRESSURE);
        if (s == null) {
            JSObject ret = new JSObject();
            ret.put("available", false);
            call.resolve(ret);
            return;
        }
        int ms = Math.max(500, Math.min(MAX_MS, call.getInt("durationMs", DEFAULT_MS)));
        final double[] sum = { 0 };
        final int[] count = { 0 };
        final int[] accuracy = { -1 };
        final Handler handler = new Handler(Looper.getMainLooper());
        final SensorEventListener listener = new SensorEventListener() {
            @Override
            public void onSensorChanged(SensorEvent event) {
                if (event.values.length > 0 && event.values[0] > 0) {
                    sum[0] += event.values[0];
                    count[0]++;
                }
                accuracy[0] = event.accuracy;
            }

            @Override
            public void onAccuracyChanged(Sensor sensor, int acc) {
                accuracy[0] = acc;
            }
        };
        sm.registerListener(listener, s, SensorManager.SENSOR_DELAY_NORMAL, handler);
        handler.postDelayed(() -> {
            sm.unregisterListener(listener);
            if (count[0] == 0) {
                call.reject("The barometer sent no readings. Try again.", "NO_READING");
                return;
            }
            JSObject ret = new JSObject();
            ret.put("available", true);
            ret.put("hPa", sum[0] / count[0]);
            ret.put("samples", count[0]);
            ret.put("accuracy", accuracy[0]);
            ret.put("sensor", s.getVendor() + " " + s.getName());
            call.resolve(ret);
        }, ms);
    }
}
