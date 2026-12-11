import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { sites } from './model.mjs';

export const independentPortal={id:'independent',name:'Independent Doctor Workspace',port:8104,color:'teal',independent:true};

export const registrySchema = `CREATE TABLE IF NOT EXISTS hospitals (
  slot INTEGER PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  salt TEXT NOT NULL,
  doctor_hash TEXT NOT NULL
)`;

export function registeredHospitals(db) {
  return db.prepare('SELECT slot,id,name FROM hospitals ORDER BY slot').all().map(row=>({
    id:row.id,name:row.name,port:8300+row.slot,internal:8400+row.slot,color:'teal',
  }));
}

export function localRegistry(data) {
  const path=resolve(data,'coord','rarelink.sqlite');
  if (!existsSync(path)) return [];
  const database=new DatabaseSync(path,{readOnly:true});
  try {
    database.exec('PRAGMA busy_timeout=3000;');
    if (!database.prepare("SELECT 1 FROM sqlite_master WHERE name='hospitals' AND type='table'").get()) return [];
    return registeredHospitals(database);
  } finally {
    database.close();
  }
}

export function localDoctor(data,id) {
  const database=new DatabaseSync(resolve(data,'coord','rarelink.sqlite'),{readOnly:true});
  try {
    database.exec('PRAGMA busy_timeout=3000;');
    const {salt,doctor_hash:hash,founder}=database.prepare('SELECT * FROM hospitals WHERE id=?').get(id);
    return {salt,hash,founder};
  } finally {
    database.close();
  }
}

export const allSites = data => [...sites,...localRegistry(data)];
export const localFederationKey = id => 'local-federation-'+id;
