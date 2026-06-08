export class EventEmitter {
  constructor() {
    // Internal dictionary to store events and their corresponding callback arrays
    this._events = {};
  }

  // Subscribe to an event
  on(event, callback) {
    // If the event doesn't exist yet, initialize it with an empty array
    if (!this._events[event]) {
      this._events[event] = [];
    }
    // Add the callback to the event's list of listeners
    this._events[event].push(callback);
  }

  // Emit/trigger an event, passing optional data to the listeners
  emit(event, data) {
    // If no listeners are registered for this event, do nothing
    if (!this._events[event]) return;
    
    // Execute all registered callbacks with the provided data payload
    this._events[event].forEach(callback => callback(data));
  }

  // Unsubscribe from an event
  off(event, callback) {
    // If the event doesn't exist, do nothing
    if (!this._events[event]) return;
    
    // Filter out the specific callback from the listeners array
    this._events[event] = this._events[event].filter(cb => cb !== callback);
  }
}