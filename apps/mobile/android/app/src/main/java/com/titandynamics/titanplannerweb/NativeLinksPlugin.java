package com.titandynamics.titanplannerweb;

import android.Manifest;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.hardware.usb.UsbDevice;
import android.hardware.usb.UsbDeviceConnection;
import android.hardware.usb.UsbManager;
import android.os.Build;
import android.util.Base64;
import android.view.WindowManager;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.hoho.android.usbserial.driver.UsbSerialDriver;
import com.hoho.android.usbserial.driver.UsbSerialPort;
import com.hoho.android.usbserial.driver.UsbSerialProber;
import com.hoho.android.usbserial.util.SerialInputOutputManager;
import java.io.IOException;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.Socket;
import java.net.SocketAddress;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * What a WebView lacks: USB serial, UDP and TCP, and going on with the screen off. It carries bytes and knows nothing of MAVLink. The page has
 * its other half in src/native.ts. Events: `data` {id, data}, `gone` {id, why}, `usb` {} when something was plugged in or out.
 */
@CapacitorPlugin(name = "NativeLinks", permissions = @Permission(strings = { Manifest.permission.POST_NOTIFICATIONS }, alias = "notifications"))
public class NativeLinksPlugin extends Plugin {

    private static final String ALLOW = "com.titandynamics.titanplannerweb.USB";
    /** packets for a line that takes none; as many as packages/ui/src/connection/radios.ts lets wait */
    private static final int WAIT_MS = 1000;

    private interface Line {
        void write(byte[] data) throws IOException;
        void close();
    }

    private static final class Open {
        final Line line;
        final ExecutorService writes = Executors.newSingleThreadExecutor();

        Open(Line line) {
            this.line = line;
        }
    }

    private final Map<String, Open> lines = new ConcurrentHashMap<>();
    private final Map<String, PluginCall> asking = new ConcurrentHashMap<>();
    private final ExecutorService work = Executors.newCachedThreadPool();
    private UsbManager usb;

    private final BroadcastReceiver receiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            UsbDevice device = intent.getParcelableExtra(UsbManager.EXTRA_DEVICE);
            if (device == null) return;
            if (ALLOW.equals(intent.getAction())) {
                PluginCall call = asking.remove(device.getDeviceName());
                if (call == null) return;
                if (usb.hasPermission(device)) work.execute(() -> openSerial(call, device));
                else call.reject("The device was not allowed.");
                return;
            }
            if (UsbManager.ACTION_USB_DEVICE_DETACHED.equals(intent.getAction())) {
                PluginCall call = asking.remove(device.getDeviceName());
                if (call != null) call.reject("The device was unplugged.");
                for (String id : lines.keySet()) if (id.startsWith("usb:" + device.getDeviceName() + "#")) gone(id, "The device was unplugged.");
            }
            notifyListeners("usb", new JSObject());
        }
    };

    @Override
    public void load() {
        usb = (UsbManager) getContext().getSystemService(Context.USB_SERVICE);
        IntentFilter filter = new IntentFilter(ALLOW);
        filter.addAction(UsbManager.ACTION_USB_DEVICE_ATTACHED);
        filter.addAction(UsbManager.ACTION_USB_DEVICE_DETACHED);
        ContextCompat.registerReceiver(getContext(), receiver, filter, ContextCompat.RECEIVER_EXPORTED);
    }

    @Override
    protected void handleOnDestroy() {
        getContext().unregisterReceiver(receiver);
        for (String id : lines.keySet()) shut(id);
        getContext().stopService(new Intent(getContext(), LinkService.class));
    }

    /** {ports: [{device, port, vendorId, productId, name, serial, allowed}], addresses: this device's own IPv4 addresses} */
    @PluginMethod
    public void list(PluginCall call) {
        JSArray ports = new JSArray();
        for (UsbSerialDriver driver : UsbSerialProber.getDefaultProber().findAllDrivers(usb)) {
            UsbDevice d = driver.getDevice();
            boolean allowed = usb.hasPermission(d);
            for (UsbSerialPort p : driver.getPorts()) {
                JSObject o = new JSObject();
                o.put("device", d.getDeviceName());
                o.put("port", p.getPortNumber());
                o.put("vendorId", d.getVendorId());
                o.put("productId", d.getProductId());
                o.put("name", d.getProductName() == null ? "USB serial" : d.getProductName());
                // Android tells it only once the device is allowed
                if (allowed && d.getSerialNumber() != null) o.put("serial", d.getSerialNumber());
                o.put("allowed", allowed);
                ports.put(o);
            }
        }
        JSArray addresses = new JSArray();
        try {
            for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                Collections.list(n.getInetAddresses()).forEach((a) -> {
                    if (a instanceof java.net.Inet4Address && !a.isLoopbackAddress()) addresses.put(a.getHostAddress());
                });
            }
        } catch (Exception e) {
            // none to tell
        }
        JSObject r = new JSObject();
        r.put("ports", ports);
        r.put("addresses", addresses);
        call.resolve(r);
    }

    /** {device, port, baud} -> {id}. Asks the person for the device where that is needed. */
    @PluginMethod
    public void openUsb(PluginCall call) {
        UsbDevice d = usb.getDeviceList().get(call.getString("device", ""));
        if (d == null) {
            call.reject("The device is not plugged in.");
        } else if (usb.hasPermission(d)) {
            work.execute(() -> openSerial(call, d));
        } else {
            PluginCall before = asking.put(d.getDeviceName(), call);
            if (before != null) before.reject("Asked for again.");
            int mutable = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? PendingIntent.FLAG_MUTABLE : 0;
            usb.requestPermission(d, PendingIntent.getBroadcast(getContext(), 0, new Intent(ALLOW).setPackage(getContext().getPackageName()), mutable));
        }
    }

    private void openSerial(PluginCall call, UsbDevice device) {
        UsbSerialDriver driver = UsbSerialProber.getDefaultProber().probeDevice(device);
        List<UsbSerialPort> ports = driver == null ? Collections.emptyList() : driver.getPorts();
        int number = call.getInt("port", 0);
        if (number < 0 || number >= ports.size()) {
            call.reject("The device has no serial port.");
            return;
        }
        String id = "usb:" + device.getDeviceName() + "#" + number;
        if (lines.containsKey(id)) {
            call.reject("The port is open already.");
            return;
        }
        UsbSerialPort port = ports.get(number);
        UsbDeviceConnection connection = usb.openDevice(device);
        if (connection == null) {
            call.reject("Android did not open the device.");
            return;
        }
        try {
            port.open(connection);
            port.setParameters(call.getInt("baud", 460800), 8, UsbSerialPort.STOPBITS_1, UsbSerialPort.PARITY_NONE);
            // As packages/transports/src/serial.ts leaves them. An ESP32's reset circuit acts when the two differ: both go together.
            // DTR before RTS.
            port.setDTR(true);
            port.setRTS(true);
        } catch (IOException | UnsupportedOperationException e) {
            try {
                port.close();
            } catch (IOException ignored) {
                connection.close();
            }
            call.reject(String.valueOf(e.getMessage()));
            return;
        }
        SerialInputOutputManager reader = new SerialInputOutputManager(
            port,
            new SerialInputOutputManager.Listener() {
                @Override
                public void onNewData(byte[] data) {
                    received(id, data);
                }

                @Override
                public void onRunError(Exception e) {
                    gone(id, "The device was unplugged, or stopped working.");
                }
            }
        );
        opened(call, id, new Line() {
            @Override
            public void write(byte[] data) throws IOException {
                port.write(data, WAIT_MS);
            }

            @Override
            public void close() {
                reader.setListener(null);
                reader.stop();
                try {
                    // RTS first: with it alone on, an ESP32 stays in reset
                    port.setRTS(false);
                    port.setDTR(false);
                } catch (IOException | UnsupportedOperationException ignored) {
                    // it is gone
                }
                try {
                    port.close();
                } catch (IOException ignored) {
                    // it is gone
                }
            }
        });
        reader.start();
    }

    /** {kind: udp|udpcl|tcp, host?, port} -> {id}. `udp` listens, and answers the one it heard last. */
    @PluginMethod
    public void openNet(PluginCall call) {
        String kind = call.getString("kind", "");
        String host = call.getString("host", "");
        int port = call.getInt("port", 0);
        String id = kind + ":" + host + ":" + port;
        if (lines.containsKey(id)) {
            call.reject("The link is open already.");
            return;
        }
        work.execute(() -> {
            try {
                if ("tcp".equals(kind)) openTcp(call, id, host, port);
                else openUdp(call, id, "udpcl".equals(kind) ? new InetSocketAddress(host, port) : null, "udpcl".equals(kind) ? call.getInt("localPort", 0) : port);
            } catch (IOException e) {
                call.reject(String.valueOf(e.getMessage()));
            }
        });
    }

    private void openTcp(PluginCall call, String id, String host, int port) throws IOException {
        Socket socket = new Socket();
        try {
            socket.connect(new InetSocketAddress(host, port), 10_000);
            socket.setTcpNoDelay(true);
        } catch (IOException e) {
            socket.close();
            throw e;
        }
        opened(call, id, new Line() {
            @Override
            public void write(byte[] data) throws IOException {
                socket.getOutputStream().write(data);
            }

            @Override
            public void close() {
                try {
                    socket.close();
                } catch (IOException ignored) {
                    // it is gone
                }
            }
        });
        byte[] buffer = new byte[8192];
        try {
            for (int n; (n = socket.getInputStream().read(buffer)) >= 0;) received(id, Arrays.copyOf(buffer, n));
            gone(id, host + " closed the connection.");
        } catch (IOException e) {
            gone(id, String.valueOf(e.getMessage()));
        }
    }

    private void openUdp(PluginCall call, String id, SocketAddress to, int localPort) throws IOException {
        DatagramSocket socket = new DatagramSocket(null);
        try {
            socket.setReuseAddress(true);
            socket.bind(new InetSocketAddress(localPort));
        } catch (IOException e) {
            socket.close();
            throw e;
        }
        SocketAddress[] other = { to };
        opened(call, id, new Line() {
            @Override
            public void write(byte[] data) throws IOException {
                SocketAddress at = other[0];
                if (at != null) socket.send(new DatagramPacket(data, data.length, at));
            }

            @Override
            public void close() {
                socket.close();
            }
        });
        byte[] buffer = new byte[65535];
        while (!socket.isClosed()) {
            DatagramPacket p = new DatagramPacket(buffer, buffer.length);
            try {
                socket.receive(p);
            } catch (IOException e) {
                if (!socket.isClosed()) gone(id, String.valueOf(e.getMessage()));
                return;
            }
            if (to == null) other[0] = p.getSocketAddress();
            received(id, Arrays.copyOf(p.getData(), p.getLength()));
        }
    }

    /** {id, data} */
    @PluginMethod
    public void write(PluginCall call) {
        String id = call.getString("id", "");
        Open open = lines.get(id);
        if (open == null) {
            call.reject("The link is not open.");
            return;
        }
        byte[] data = Base64.decode(call.getString("data", ""), Base64.NO_WRAP);
        open.writes.execute(() -> {
            try {
                open.line.write(data);
                call.resolve();
            } catch (IOException e) {
                call.reject(String.valueOf(e.getMessage()));
            }
        });
    }

    @PluginMethod
    public void close(PluginCall call) {
        shut(call.getString("id", ""));
        call.resolve();
    }

    /** {on, text}: a link is open, with the notification Android asks for. */
    @PluginMethod
    public void keepRunning(PluginCall call) {
        Intent service = new Intent(getContext(), LinkService.class).putExtra(LinkService.TEXT, call.getString("text", ""));
        if (call.getBoolean("on", false)) {
            try {
                ContextCompat.startForegroundService(getContext(), service);
            } catch (RuntimeException e) {
                // Android allows it only from an app in front
                call.reject(String.valueOf(e.getMessage()));
                return;
            }
            // without leave the service runs all the same, and its notification is not shown: it is asked for once
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && getPermissionState("notifications") == PermissionState.PROMPT) {
                requestPermissionForAlias("notifications", call, "asked");
                return;
            }
        } else {
            getContext().stopService(service);
        }
        call.resolve();
    }

    @PermissionCallback
    private void asked(PluginCall call) {
        call.resolve();
    }

    /** {on}: while the aircraft is armed */
    @PluginMethod
    public void keepScreenOn(PluginCall call) {
        boolean on = call.getBoolean("on", false);
        getActivity().runOnUiThread(() -> {
            if (on) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            call.resolve();
        });
    }

    private void opened(PluginCall call, String id, Line line) {
        lines.put(id, new Open(line));
        JSObject r = new JSObject();
        r.put("id", id);
        call.resolve(r);
    }

    private void received(String id, byte[] data) {
        if (!lines.containsKey(id)) return;
        JSObject o = new JSObject();
        o.put("id", id);
        o.put("data", Base64.encodeToString(data, Base64.NO_WRAP));
        notifyListeners("data", o);
    }

    private void gone(String id, String why) {
        if (!shut(id)) return;
        JSObject o = new JSObject();
        o.put("id", id);
        o.put("why", why);
        notifyListeners("gone", o);
    }

    private boolean shut(String id) {
        Open open = lines.remove(id);
        if (open == null) return false;
        open.writes.shutdown();
        open.line.close();
        return true;
    }
}
