import { ThermalPrinter, bytesToBase64 } from '@devlas/capacitor-thermal-printer';

(function () {
  const isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  const savedKey = 'psc_impresora_bt_classic_address';

  // El plugin térmico administra el permiso Android BLUETOOTH_CONNECT.
  // No basta con solicitarlo mediante un puente nativo separado: ThermalPrinter
  // también debe registrar su propio estado de permiso antes de listar/imprimir.
  async function ensureBluetoothPermission(address) {
    if (!isNative) {
      throw new Error('La impresión Bluetooth clásica requiere abrir Perdomo Capital desde el APK Android.');
    }
    if (!ThermalPrinter || typeof ThermalPrinter.requestPermission !== 'function') {
      throw new Error('El módulo de impresión no incluye la solicitud de permisos Bluetooth. Actualiza el APK.');
    }

    const target = { transport: 'bluetooth' };
    if (address) target.address = address;

    const result = await ThermalPrinter.requestPermission(target);
    if (!result || result.granted !== true) {
      throw new Error('Android no concedió BLUETOOTH_CONNECT. Activa el permiso Dispositivos cercanos para Perdomo Capital en Ajustes.');
    }
    return result;
  }

  async function listPaired(address) {
    const targetAddress = address || localStorage.getItem(savedKey) || undefined;
    await ensureBluetoothPermission(targetAddress);
    const result = await ThermalPrinter.list({ transport: 'bluetooth' });
    return (result && Array.isArray(result.devices)) ? result.devices : [];
  }

  async function connect(address) {
    if (!address) throw new Error('Selecciona una impresora Bluetooth.');
    const devices = await listPaired(address);
    const device = devices.find(d => String(d.address || '').toUpperCase() === String(address).toUpperCase());
    if (!device) throw new Error('La impresora no aparece emparejada. Emparéjala primero desde Ajustes > Bluetooth del teléfono.');
    localStorage.setItem(savedKey, device.address);
    return device;
  }

  async function print(address, bytes) {
    if (!address) throw new Error('Selecciona primero una impresora Bluetooth.');
    if (!(bytes instanceof Uint8Array) && !ArrayBuffer.isView(bytes)) {
      throw new Error('El recibo no contiene datos válidos para imprimir.');
    }
    const devices = await listPaired(address);
    const device = devices.find(d => String(d.address || '').toUpperCase() === String(address).toUpperCase());
    if (!device) throw new Error('La impresora ya no está emparejada. Vuelve a emparejarla en Ajustes > Bluetooth.');
    const payload = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    await ThermalPrinter.print({ transport: 'bluetooth', address: device.address, data: bytesToBase64(payload) });
  }

  window.PSCNativePrinter = {
    isNative,
    listPaired,
    connect,
    print,
    getSavedAddress: () => localStorage.getItem(savedKey) || '',
    clear: () => localStorage.removeItem(savedKey)
  };
})();
