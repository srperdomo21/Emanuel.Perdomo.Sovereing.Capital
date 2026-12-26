import { registerPlugin } from '@capacitor/core';
import { ThermalPrinter, bytesToBase64 } from '@devlas/capacitor-thermal-printer';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

// En Capacitor 6 los plugins personalizados deben registrarse desde JS con
// registerPlugin(); window.Capacitor.Plugins no es el registro fiable para ellos.
const BluetoothPermission = registerPlugin('BluetoothPermission');

(function () {
  const isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  const savedKey = 'psc_impresora_bt_classic_address';

  async function ensureBluetoothPermission(address) {
    if (!isNative) throw new Error('La impresión Bluetooth clásica requiere abrir Perdomo Capital desde el APK Android.');
    if (!ThermalPrinter || typeof ThermalPrinter.requestPermission !== 'function') {
      throw new Error('No se encontró el gestor de permisos Bluetooth del módulo térmico.');
    }
    const result = await ThermalPrinter.requestPermission({ transport: 'bluetooth', address: address });
    if (!result || result.granted !== true) {
      throw new Error('Android no concedió los permisos Bluetooth para dispositivos cercanos. Entra en Ajustes > Aplicaciones > Perdomo Capital > Permisos y permite Dispositivos cercanos. Luego vuelve a buscar la impresora.');
    }
    return result;
  }

  async function listPaired() {
    if (!isNative) throw new Error('La búsqueda Bluetooth clásica requiere el APK Android.');
    const result = await ThermalPrinter.list({ transport: 'bluetooth' });
    return (result && Array.isArray(result.devices)) ? result.devices : [];
  }

  async function requestPrinterPermission(address) {
    if (!address) throw new Error('No se seleccionó la dirección de la impresora.');
    if (!ThermalPrinter || typeof ThermalPrinter.requestPermission !== 'function') {
      throw new Error('El módulo de impresión no expone requestPermission(). Revisa la versión instalada del plugin.');
    }
    const permission = await ThermalPrinter.requestPermission({ transport: 'bluetooth', address: address });
    if (!permission || permission.granted !== true) {
      throw new Error('Android no autorizó BLUETOOTH_CONNECT/BLUETOOTH_SCAN. Activa el permiso Dispositivos cercanos para Perdomo Capital.');
    }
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

  window.PSCNativeShare = {
    isNative,
    shareBlob: async function(blob, fileName, message) {
      if (!isNative) throw new Error('El envío nativo solo está disponible dentro de la APK.');
      if (!blob) throw new Error('No se recibió la imagen del recibo.');
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('No se pudo preparar la imagen del recibo.'));
        reader.readAsDataURL(blob);
      });
      const base64 = dataUrl.split(',')[1];
      if (!base64) throw new Error('No se pudo convertir el recibo a PNG.');
      const saved = await Filesystem.writeFile({
        path: fileName || ('Recibo_Perdomo_' + Date.now() + '.png'),
        data: base64,
        directory: Directory.Cache,
        recursive: true
      });
      if (!saved || !saved.uri) throw new Error('Android no pudo preparar el archivo para compartir.');
      await Share.share({
        title: 'Recibo de pago',
        text: message || 'Recibo de pago oficial.',
        files: [saved.uri],
        dialogTitle: 'Enviar recibo'
      });
      return true;
    }
  };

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

