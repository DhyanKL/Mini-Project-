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
);
CREATE TABLE IF NOT EXISTS removed_hospitals (
  id TEXT PRIMARY KEY
)`;

export function removedHospitalIds(db) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name='removed_hospitals' AND type='table'").get()) return new Set();
  return new Set(db.prepare('SELECT id FROM removed_hospitals').all().map(row => row.id));
}

export function registeredHospitals(db) {
  return db.prepare('SELECT slot,id,name FROM hospitals ORDER BY slot').all().map(row=>({
    id:row.id,name:row.name,port:8300+row.slot,internal:8400+row.slot,color:'teal',
  }));
}

export function localRegistry(data) {
  const path=resolve(data,'coord','rarelink.sqlite');
  if (!existsSync(path)) return {hospitals:[], removed:new Set()};
  const database=new DatabaseSync(path,{readOnly:true});
  try {
    database.exec('PRAGMA busy_timeout=3000;');
    const hospitals = database.prepare("SELECT 1 FROM sqlite_master WHERE name='hospitals' AND type='table'").get()
      ? registeredHospitals(database) : [];
    return {hospitals, removed:removedHospitalIds(database)};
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

export function allSites(data) {
  const {hospitals, removed} = localRegistry(data);
  return [...sites.filter(s => !removed.has(s.id)), ...hospitals];
}
export const localFederationKey = id => 'local-federation-'+id;
