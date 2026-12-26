import { ThermalPrinter, bytesToBase64 } from '@devlas/capacitor-thermal-printer';

(function () {
  const isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  const savedKey = 'psc_impresora_bt_classic_address';

  async function ensureBluetoothPermission() {
    if (!isNative) throw new Error('La impresión Bluetooth clásica requiere abrir Perdomo Capital desde el APK Android.');
    const plugins = window.Capacitor && window.Capacitor.Plugins;
    const bridge = plugins && plugins.BluetoothPermission;
    if (!bridge || typeof bridge.requestBluetoothConnect !== 'function') {
      throw new Error('Este APK no incluye el módulo nativo BluetoothPermission. Debes instalar el APK recién compilado.');
    }
    const result = await bridge.requestBluetoothConnect();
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

  async function connect(address) {
    if (!address) throw new Error('Selecciona una impresora Bluetooth.');
    const devices = await listPaired();
    const device = devices.find(d => String(d.address || '').toUpperCase() === String(address).toUpperCase());
    if (!device) throw new Error('La impresora no aparece emparejada. Emparéjala primero desde Ajustes > Bluetooth del teléfono.');
    localStorage.setItem(savedKey, device.address);
    return device;
  }

  async function print(address, bytes) {
    if (!address) throw new Error('Selecciona primero una impresora Bluetooth.');
    if (!(bytes instanceof Uint8Array) && !ArrayBuffer.isView(bytes)) throw new Error('El recibo no contiene datos válidos para imprimir.');
    await ensureBluetoothPermission();
    const devices = await ThermalPrinter.list({ transport: 'bluetooth' });
    const device = (devices && Array.isArray(devices.devices) ? devices.devices : []).find(d => String(d.address || '').toUpperCase() === String(address).toUpperCase());
    if (!device) throw new Error('La impresora ya no está emparejada. Vuelve a emparejarla en Ajustes > Bluetooth.');
    const payload = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    await ThermalPrinter.print({ transport: 'bluetooth', address: device.address, data: bytesToBase64(payload) });
  }

  window.PSCNativePrinter = {
    isNative, listPaired, connect, print,
    getSavedAddress: () => localStorage.getItem(savedKey) || '',
    clear: () => localStorage.removeItem(savedKey)
  };
})();
