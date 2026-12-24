import { ThermalPrinter, bytesToBase64 } from '@devlas/capacitor-thermal-printer';

(function () {
  const isNative = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  const savedKey = 'psc_impresora_bt_classic_address';

  async function listPaired() {
    if (!isNative) throw new Error('La búsqueda de impresoras emparejadas requiere la aplicación Android.');
    const result = await ThermalPrinter.list({ transport: 'bluetooth' });
    return (result && result.devices) || [];
  }

  async function connect(address) {
    const devices = await listPaired();
    const device = devices.find(d => String(d.address).toUpperCase() === String(address).toUpperCase());
    if (!device) throw new Error('La impresora no aparece emparejada. Emparejala primero desde Ajustes > Bluetooth del teléfono.');
    const permission = await ThermalPrinter.requestPermission({ transport: 'bluetooth', address: device.address });
    if (permission && permission.granted === false) throw new Error('Permiso Bluetooth denegado.');
    localStorage.setItem(savedKey, device.address);
    return device;
  }

  async function print(address, bytes) {
    if (!address) throw new Error('Selecciona primero una impresora Bluetooth.');
    const devices = await listPaired();
    const device = devices.find(d => String(d.address).toUpperCase() === String(address).toUpperCase());
    if (!device) throw new Error('La impresora ya no está emparejada. Vuelve a emparejarla en Ajustes Bluetooth.');
    const permission = await ThermalPrinter.requestPermission({ transport: 'bluetooth', address: device.address });
    if (permission && permission.granted === false) throw new Error('Permiso BLUETOOTH_CONNECT denegado.');
    await ThermalPrinter.print({ transport: 'bluetooth', address: device.address, data: bytesToBase64(bytes) });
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