import { ThermalPrinter, bytesToBase64 } from '@devlas/capacitor-thermal-printer';

(function () {
  const isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  const savedKey = 'psc_impresora_bt_classic_address';

  async function ensureBluetoothPermission() {
    if (!isNative) {
      throw new Error('La impresión Bluetooth clásica requiere abrir Perdomo Capital desde el APK Android.');
    }

    // El plugin térmico ya implementa el permiso Android nativo.
    // Debe solicitarse antes de consultar dispositivos emparejados.
    if (!ThermalPrinter || typeof ThermalPrinter.requestPermission !== 'function') {
      throw new Error('El módulo térmico instalado no expone requestPermission. No se puede consultar Bluetooth de forma segura.');
    }

    const permission = await ThermalPrinter.requestPermission({ transport: 'bluetooth' });
    if (permission && permission.granted === false) {
      throw new Error('Android no concedió el permiso Dispositivos cercanos (BLUETOOTH_CONNECT). Actívalo en Ajustes > Aplicaciones > Perdomo Capital > Permisos.');
    }
    return permission;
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
    if (!(bytes instanceof Uint8Array) && !ArrayBuffer.isView(bytes)) {
      throw new Error('El recibo no contiene datos válidos para imprimir.');
    }
    const devices = await listPaired();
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
