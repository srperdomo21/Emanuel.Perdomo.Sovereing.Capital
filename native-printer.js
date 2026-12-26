import { registerPlugin } from '@capacitor/core';
import { ThermalPrinter, bytesToBase64 } from '@devlas/capacitor-thermal-printer';

// En Capacitor 6 los plugins personalizados deben registrarse desde JS con
// registerPlugin(); window.Capacitor.Plugins no es el registro fiable para ellos.
const BluetoothPermission = registerPlugin('BluetoothPermission');

(function () {
  const isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  const savedKey = 'psc_impresora_bt_classic_address';

  async function ensureBluetoothPermission() {
    if (!isNative) throw new Error('La impresión Bluetooth clásica requiere abrir Perdomo Capital desde el APK Android.');
    if (!BluetoothPermission || typeof BluetoothPermission.requestBluetoothConnect !== 'function') {
      throw new Error('No se pudo inicializar el puente nativo BluetoothPermission. Verifica que instalaste el APK compilado más reciente.');
    }
    const result = await BluetoothPermission.requestBluetoothConnect();
    if (!result || result.granted !== true) {
      throw new Error('Android no concedió BLUETOOTH_CONNECT. Entra en Ajustes > Aplicaciones > Perdomo Capital > Permisos > Dispositivos cercanos y permite el acceso.');
    }
    return result;
  }

  async function listPaired() {
    await ensureBluetoothPermission();
    const result = await ThermalPrinter.list({ transport: 'bluetooth' });
    return (result && Array.isArray(result.devices)) ? result.devices : [];
  }

  async function requestPrinterPermission(address) {
    await ensureBluetoothPermission();
    if (!address) return;
    if (!ThermalPrinter || typeof ThermalPrinter.requestPermission !== 'function') {
      throw new Error('El módulo de impresión no expone requestPermission(). Revisa la versión instalada del plugin.');
    }
    await ThermalPrinter.requestPermission({ transport: 'bluetooth', address: address });
  }

  async function connect(address) {
    if (!address) throw new Error('Selecciona una impresora Bluetooth.');
    await requestPrinterPermission(address);
    const devices = await listPaired();
    const device = devices.find(d => String(d.address || '').toUpperCase() === String(address).toUpperCase());
    if (!device) throw new Error('La impresora no aparece emparejada. Emparéjala primero desde Ajustes > Bluetooth del teléfono.');
    localStorage.setItem(savedKey, device.address);
    return device;
  }

  async function print(address, bytes) {
    if (!address) throw new Error('Selecciona primero una impresora Bluetooth.');
    if (!(bytes instanceof Uint8Array) && !ArrayBuffer.isView(bytes)) throw new Error('El recibo no contiene datos válidos para imprimir.');
    await requestPrinterPermission(address);
    const devices = await ThermalPrinter.list({ transport: 'bluetooth' });
    const device = (devices && Array.isArray(devices.devices) ? devices.devices : []).find(d => String(d.address || '').toUpperCase() === String(address).toUpperCase());
    if (!device) throw new Error('La impresora ya no está emparejada. Vuelve a emparejarla en Ajustes > Bluetooth.');
    const payload = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    await ThermalPrinter.print({ transport: 'bluetooth', address: device.address, data: bytesToBase64(payload) });
  }

  window.PSCNativePrinter = {
    isNative, listPaired, connect, print,
    requestLocationPermission: async function () {
      if (!isNative) return { granted: false };
      if (!BluetoothPermission || typeof BluetoothPermission.requestLocationPermission !== 'function') {
        throw new Error('No se pudo inicializar el permiso GPS nativo.');
      }
      return await BluetoothPermission.requestLocationPermission();
    },
    getSavedAddress: () => localStorage.getItem(savedKey) || '',
    clear: () => localStorage.removeItem(savedKey)
  };

  // Solicita el permiso GPS en Android para que las funciones existentes
  // navigator.geolocation del sistema puedan trabajar dentro del WebView.
  if (isNative && BluetoothPermission && typeof BluetoothPermission.requestLocationPermission === 'function') {
    BluetoothPermission.requestLocationPermission().then(function (r) {
      if (!r || r.granted !== true) console.warn('Permiso de ubicación no concedido.');
    }).catch(function (e) {
      console.warn('No se pudo solicitar el permiso de ubicación:', e);
    });
  }
})();
