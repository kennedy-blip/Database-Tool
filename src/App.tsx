import { useState, useCallback, useRef } from 'react';

// ============== TYPES ==============
interface Column {
  name: string;
  type: string;
  isPrimaryKey: boolean;
  isForeignKey: boolean;
  isUnique: boolean;
  isNullable: boolean;
  references?: { table: string; column: string };
}

interface Table {
  id: string;
  name: string;
  columns: Column[];
  rows: Record<string, string>[];
}

interface Entity {
  id: string;
  name: string;
  x: number;
  y: number;
  attributes: { id: string; name: string; type: string; isPrimaryKey: boolean; isForeignKey: boolean; isComposite: boolean; isMultiValued: boolean }[];
}

interface Relationship {
  id: string;
  name: string;
  sourceEntity: string;
  targetEntity: string;
  cardinality: '1:1' | '1:N' | 'M:N';
  participation: 'total' | 'partial';
}

interface QueryResult {
  columns: string[];
  rows: Record<string, string>[];
  message?: string;
}

// ============== DATABASE ENGINE ==============
class DatabaseEngine {
  tables: Map<string, Table> = new Map();
  tableCounter = 0;

  constructor() {
    // Start with empty database
  }

  execute(sql: string): QueryResult {
    const normalized = sql.trim().toLowerCase();
    
    // CREATE TABLE
    if (normalized.startsWith('create table')) {
      return this.createTable(sql);
    }
    
    // INSERT INTO
    if (normalized.startsWith('insert')) {
      return this.insertInto(sql);
    }
    
    // SELECT
    if (normalized.startsWith('select')) {
      return this.select(sql);
    }
    
    // UPDATE
    if (normalized.startsWith('update')) {
      return this.update(sql);
    }
    
    // DELETE
    if (normalized.startsWith('delete')) {
      return this.delete(sql);
    }
    
    // DROP TABLE
    if (normalized.startsWith('drop table')) {
      return this.dropTable(sql);
    }
    
    // SHOW TABLES
    if (normalized === 'show tables') {
      return {
        columns: ['Tables'],
        rows: Array.from(this.tables.keys()).map(t => ({ Tables: t }))
      };
    }
    
    return { columns: [], rows: [], message: 'Unknown command' };
  }

  private createTable(sql: string): QueryResult {
    const match = sql.match(/create\s+table\s+(\w+)\s*\((.+)\)/i);
    if (!match) return { columns: [], rows: [], message: 'Invalid CREATE TABLE syntax' };

    const tableName = match[1].toUpperCase();
    const columnsStr = match[2];
    
    const columns: Column[] = [];
    const primaryKeys: string[] = [];
    const foreignKeys: { column: string; refTable: string; refColumn: string }[] = [];
    const uniqueCols: string[] = [];
    
    // Parse column definitions
    const parts = columnsStr.split(',').map(p => p.trim()).filter(p => p);
    
    for (const part of parts) {
      const lowerPart = part.toLowerCase();
      
      if (lowerPart.startsWith('primary key')) {
        const pkMatch = part.match(/\((.+)\)/i);
        if (pkMatch) {
          primaryKeys.push(...pkMatch[1].split(',').map(k => k.trim()));
        }
        continue;
      }
      
      if (lowerPart.startsWith('foreign key')) {
        const fkMatch = part.match(/foreign\s+key\s+(\w+)\s+references\s+(\w+)\s*\((.+)\)/i);
        if (fkMatch) {
          foreignKeys.push({
            column: fkMatch[1],
            refTable: fkMatch[2].toUpperCase(),
            refColumn: fkMatch[3]
          });
        }
        continue;
      }
      
      if (lowerPart.startsWith('unique')) {
        const uqMatch = part.match(/\((.+)\)/i);
        if (uqMatch) {
          uniqueCols.push(...uqMatch[1].split(',').map(k => k.trim()));
        }
        continue;
      }
      
      // Regular column
      const colMatch = part.match(/^(\w+)\s+(\w+(?:\(.+\))?)/i);
      if (colMatch) {
        const colName = colMatch[1];
        const colType = colMatch[2];
        const isPK = primaryKeys.includes(colName);
        const isFK = foreignKeys.some(fk => fk.column === colName);
        const isUQ = uniqueCols.includes(colName) || lowerPart.includes('unique');
        const isNullable = !lowerPart.includes('not null') && !isPK;
        
        let references: Column['references'];
        if (isFK) {
          const fk = foreignKeys.find(fk => fk.column === colName);
          if (fk) references = { table: fk.refTable, column: fk.refColumn };
        }
        
        columns.push({
          name: colName,
          type: colType.toUpperCase(),
          isPrimaryKey: isPK,
          isForeignKey: isFK,
          isUnique: isUQ,
          isNullable,
          references
        });
      }
    }
    
    this.tables.set(tableName, {
      id: `table_${this.tableCounter++}`,
      name: tableName,
      columns,
      rows: []
    });
    
    return { columns: [], rows: [], message: `Table ${tableName} created successfully` };
  }

  private insertInto(sql: string): QueryResult {
    const match = sql.match(/insert\s+into\s+(\w+)\s*\((.+)\)\s*values\s*\((.+)\)/i);
    if (!match) return { columns: [], rows: [], message: 'Invalid INSERT syntax' };

    const tableName = match[1].toUpperCase();
    const table = this.tables.get(tableName);
    if (!table) return { columns: [], rows: [], message: `Table ${tableName} not found` };

    const columns = match[2].split(',').map(c => c.trim());
    const values = match[3].split(',').map(v => v.trim().replace(/^['"]|['"]$/g, ''));

    const row: Record<string, string> = {};
    columns.forEach((col, idx) => {
      row[col] = values[idx];
    });

    table.rows.push(row);
    return { columns: [], rows: [], message: `1 row inserted into ${tableName}` };
  }

  private select(sql: string): QueryResult {
    const normalized = sql.toLowerCase();
    
    // JOIN query
    if (normalized.includes(' join ')) {
      return this.handleJoin(sql);
    }
    
    const match = sql.match(/select\s+(.+?)\s+from\s+(\w+)(?:\s+where\s+(.+?))?(?:\s+order\s+by\s+(.+?))?(?:\s+limit\s+(\d+))?$/i);
    if (!match) return { columns: [], rows: [], message: 'Invalid SELECT syntax' };

    const selectCols = match[1].trim();
    const tableName = match[2].toUpperCase();
    const whereClause = match[3];
    const orderBy = match[4];
    const limit = match[5] ? parseInt(match[5]) : undefined;

    const table = this.tables.get(tableName);
    if (!table) return { columns: [], rows: [], message: `Table ${tableName} not found` };

    let rows = [...table.rows];

    // WHERE clause
    if (whereClause) {
      rows = this.applyWhere(rows, whereClause);
    }

    // ORDER BY
    if (orderBy) {
      const orderMatch = orderBy.match(/(\w+)(?:\s+(asc|desc))?/i);
      if (orderMatch) {
        const col = orderMatch[1];
        const dir = (orderMatch[2] || 'asc').toLowerCase();
        rows.sort((a, b) => {
          const valA = a[col] || '';
          const valB = b[col] || '';
          return dir === 'asc' ? valA.localeCompare(valB) : valB.localeCompare(valA);
        });
      }
    }

    // LIMIT
    if (limit) {
      rows = rows.slice(0, limit);
    }

    // SELECT columns
    let columns: string[];
    if (selectCols === '*') {
      columns = table.columns.map(c => c.name);
    } else {
      columns = selectCols.split(',').map(c => c.trim());
    }

    const resultRows = rows.map(row => {
      const result: Record<string, string> = {};
      columns.forEach(col => {
        result[col] = row[col] || '';
      });
      return result;
    });

    return { columns, rows: resultRows };
  }

  private handleJoin(sql: string): QueryResult {
    const match = sql.match(/select\s+(.+?)\s+from\s+(\w+)(?:\s+(inner|left|right)\s+)?join\s+(\w+)\s+on\s+(\w+)\.(\w+)\s*=\s*(\w+)\.(\w+)/i);
    if (!match) return { columns: [], rows: [], message: 'Invalid JOIN syntax' };

    const selectCols = match[1].trim();
    const table1Name = match[2].toUpperCase();
    const joinType = (match[3] || 'inner').toLowerCase();
    const table2Name = match[4].toUpperCase();
    const col1Table = match[5].toUpperCase();
    const col1Name = match[6];
    const col2Name = match[8];

    const table1 = this.tables.get(table1Name);
    const table2 = this.tables.get(table2Name);
    if (!table1 || !table2) return { columns: [], rows: [], message: 'Table not found' };

    const joinedRows: Record<string, string>[] = [];
    const onColumn1 = col1Table === table1Name ? col1Name : col2Name;
    const onColumn2 = col1Table === table1Name ? col2Name : col1Name;

    table1.rows.forEach(row1 => {
      const key1 = row1[onColumn1];
      const matches = table2.rows.filter(row2 => row2[onColumn2] === key1);
      
      if (joinType === 'inner' && matches.length === 0) return;
      
      if (matches.length === 0 && joinType === 'left') {
        const newRow: Record<string, string> = {};
        table1.columns.forEach(c => newRow[c.name] = row1[c.name] || '');
        table2.columns.forEach(c => newRow[c.name] = '');
        joinedRows.push(newRow);
      } else {
        matches.forEach(row2 => {
          const newRow: Record<string, string> = {};
          if (selectCols === '*') {
            [...table1.columns, ...table2.columns].forEach(c => {
              newRow[c.name] = row1[c.name] || row2[c.name] || '';
            });
          } else {
            selectCols.split(',').forEach(c => {
              const colName = c.trim();
              newRow[colName] = row1[colName] || row2[colName] || '';
            });
          }
          joinedRows.push(newRow);
        });
      }
    });

    const columns = selectCols === '*'
      ? [...new Set([...table1.columns.map(c => c.name), ...table2.columns.map(c => c.name)])]
      : selectCols.split(',').map(c => c.trim());

    return { columns, rows: joinedRows };
  }

  private applyWhere(rows: Record<string, string>[], where: string): Record<string, string>[] {
    const match = where.match(/(\w+)\s*(=|>|<|>=|<=|<>|like|in)\s*(.+)/i);
    if (!match) return rows;

    const column = match[1];
    const operator = match[2].toLowerCase();
    let value = match[3].trim();

    // Handle IN clause
    if (operator === 'in') {
      const values = value.match(/\((.+)\)/i)?.[1].split(',').map(v => v.trim().replace(/^['"]|['"]$/g, '')) || [];
      return rows.filter(row => values.includes(row[column]));
    }

    // Handle LIKE
    if (operator === 'like') {
      const pattern = value.replace(/%/g, '.*').replace(/_/g, '.');
      const regex = new RegExp(`^${pattern}$`, 'i');
      return rows.filter(row => regex.test(row[column]));
    }

    // Remove quotes from value
    value = value.replace(/^['"]|['"]$/g, '');

    return rows.filter(row => {
      const rowValue = row[column] || '';
      
      switch (operator) {
        case '=': return rowValue.toLowerCase() === value.toLowerCase();
        case '>': return parseFloat(rowValue) > parseFloat(value);
        case '<': return parseFloat(rowValue) < parseFloat(value);
        case '>=': return parseFloat(rowValue) >= parseFloat(value);
        case '<=': return parseFloat(rowValue) <= parseFloat(value);
        case '<>': return rowValue.toLowerCase() !== value.toLowerCase();
        default: return true;
      }
    });
  }

  private update(sql: string): QueryResult {
    const match = sql.match(/update\s+(\w+)\s+set\s+(.+?)(?:\s+where\s+(.+))?$/i);
    if (!match) return { columns: [], rows: [], message: 'Invalid UPDATE syntax' };

    const tableName = match[1].toUpperCase();
    const table = this.tables.get(tableName);
    if (!table) return { columns: [], rows: [], message: `Table ${tableName} not found` };

    const setClause = match[2];
    const whereClause = match[3];

    const updates: Record<string, string> = {};
    setClause.split(',').forEach(part => {
      const [col, val] = part.split('=').map(s => s.trim());
      updates[col] = val.replace(/^['"]|['"]$/g, '');
    });

    let rows = table.rows;
    if (whereClause) {
      rows = this.applyWhere(rows, whereClause);
    }

    let count = 0;
    rows.forEach(row => {
      Object.keys(updates).forEach(col => {
        if (col in row) {
          row[col] = updates[col];
          count++;
        }
      });
    });

    return { columns: [], rows: [], message: `${count} row(s) updated` };
  }

  private delete(sql: string): QueryResult {
    const match = sql.match(/delete\s+from\s+(\w+)(?:\s+where\s+(.+))?$/i);
    if (!match) return { columns: [], rows: [], message: 'Invalid DELETE syntax' };

    const tableName = match[1].toUpperCase();
    const table = this.tables.get(tableName);
    if (!table) return { columns: [], rows: [], message: `Table ${tableName} not found` };

    const whereClause = match[2];
    const originalLength = table.rows.length;

    if (whereClause) {
      const toDelete = this.applyWhere([...table.rows], whereClause);
      const deleteKeys = new Set(toDelete.map(r => JSON.stringify(r)));
      table.rows = table.rows.filter(r => !deleteKeys.has(JSON.stringify(r)));
    } else {
      table.rows = [];
    }

    return { columns: [], rows: [], message: `${originalLength - table.rows.length} row(s) deleted` };
  }

  private dropTable(sql: string): QueryResult {
    const match = sql.match(/drop\s+table\s+(\w+)/i);
    if (!match) return { columns: [], rows: [], message: 'Invalid DROP TABLE syntax' };

    const tableName = match[1].toUpperCase();
    if (!this.tables.has(tableName)) {
      return { columns: [], rows: [], message: `Table ${tableName} not found` };
    }

    this.tables.delete(tableName);
    return { columns: [], rows: [], message: `Table ${tableName} dropped` };
  }

  getTable(tableName: string): Table | undefined {
    return this.tables.get(tableName.toUpperCase());
  }

  getAllTables(): Table[] {
    return Array.from(this.tables.values());
  }

  toJSON(): string {
    const data = {
      tables: Array.from(this.tables.entries()).map(([name, table]) => ({
        name,
        columns: table.columns,
        rows: table.rows
      }))
    };
    return JSON.stringify(data, null, 2);
  }

  loadFromJSON(jsonString: string): void {
    try {
      const data = JSON.parse(jsonString);
      this.tables.clear();
      this.tableCounter = 0;
      
      data.tables?.forEach((t: { name: string; columns: Column[]; rows: Record<string, string>[] }) => {
        this.tables.set(t.name.toUpperCase(), {
          id: `table_${this.tableCounter++}`,
          name: t.name.toUpperCase(),
          columns: t.columns,
          rows: t.rows || []
        });
      });
    } catch (e) {
      throw new Error('Invalid JSON format');
    }
  }

  loadFromSQL(sqlString: string): QueryResult {
    const statements = sqlString
      .split(';')
      .map(s => s.trim())
      .filter(s => s.length > 0);
    
    let message = '';
    for (const stmt of statements) {
      const result = this.execute(stmt);
      if (result.message) message += result.message + '; ';
    }
    
    return { columns: [], rows: [], message: message || 'SQL loaded successfully' };
  }
}

// ============== ER MODEL GENERATOR ==============
function generateERModel(tables: Table[]): { entities: Entity[]; relationships: Relationship[] } {
  const entities: Entity[] = [];
  const relationships: Relationship[] = [];
  
  const xPositions = [50, 280];
  const yPositions = [80, 280, 480, 680];
  
  tables.forEach((table, idx) => {
    const row = Math.floor(idx / 2);
    const col = idx % 2;
    
    const attributes = table.columns.map(col => ({
      id: `${table.id}_${col.name}`,
      name: col.name,
      type: col.type,
      isPrimaryKey: col.isPrimaryKey,
      isForeignKey: col.isForeignKey,
      isComposite: false,
      isMultiValued: false
    }));
    
    entities.push({
      id: table.id,
      name: table.name,
      x: xPositions[col],
      y: yPositions[Math.min(row, yPositions.length - 1)],
      attributes
    });
  });
  
  // Generate relationships from foreign keys
  tables.forEach((table) => {
    table.columns.forEach(col => {
      if (col.isForeignKey && col.references) {
        const sourceEntity = table.name;
        const targetEntity = col.references.table;
        
        // Determine cardinality based on PK/FK relationship
        let cardinality: '1:1' | '1:N' | 'M:N' = '1:N';
        const targetTable = tables.find(t => t.name === targetEntity);
        if (targetTable) {
          const isPK = targetTable.columns.some(c => c.isPrimaryKey);
          if (!isPK) cardinality = 'M:N';
        }
        
        relationships.push({
          id: `rel_${sourceEntity}_${targetEntity}`,
          name: `references`,
          sourceEntity,
          targetEntity,
          cardinality,
          participation: 'partial'
        });
      }
    });
  });
  
  return { entities, relationships };
}

// ============== MAIN COMPONENT ==============
export function App() {
  const [db] = useState(() => new DatabaseEngine());
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<QueryResult | null>(null);
  const [error, setError] = useState('');
  const [viewMode, setViewMode] = useState<'both' | 'er' | 'relational'>('both');
  const [activeTab, setActiveTab] = useState<'rules' | 'notes' | 'schema'>('schema');
  const [highlightTable, setHighlightTable] = useState<string | null>(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [importText, setImportText] = useState('');
  const [importType, setImportType] = useState<'sql' | 'json'>('sql');
  const [erData, setErData] = useState<{ entities: Entity[]; relationships: Relationship[] }>({ entities: [], relationships: [] });
  const fileInputRef = useRef<HTMLInputElement>(null);

  const refreshER = useCallback(() => {
    const tables = db.getAllTables();
    setErData(generateERModel(tables));
  }, [db]);

  const executeQuery = () => {
    if (!query.trim()) return;
    try {
      const res = db.execute(query);
      setResult(res);
      setError('');
      refreshER();
    } catch (e: any) {
      setError(e.message);
      setResult(null);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    
    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target?.result as string;
      if (file.name.endsWith('.json')) {
        try {
          db.loadFromJSON(content);
          refreshER();
          setResult({ columns: [], rows: [], message: 'JSON imported successfully!' });
        } catch (err: any) {
          setError('Invalid JSON file');
        }
      } else {
        const res = db.loadFromSQL(content);
        refreshER();
        setResult(res);
      }
    };
    reader.readAsText(file);
  };

  const exportDatabase = (format: 'sql' | 'json') => {
    if (format === 'json') {
      const json = db.toJSON();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'database.json';
      a.click();
    } else {
      let sql = '';
      db.getAllTables().forEach(table => {
        sql += `CREATE TABLE ${table.name} (\n`;
        const colDefs = table.columns.map(col => {
          let def = `  ${col.name} ${col.type}`;
          if (col.isPrimaryKey) def += ' PRIMARY KEY';
          if (!col.isNullable && !col.isPrimaryKey) def += ' NOT NULL';
          if (col.isUnique && !col.isPrimaryKey) def += ' UNIQUE';
          if (col.isForeignKey && col.references) {
            def += ` REFERENCES ${col.references.table}(${col.references.column})`;
          }
          return def;
        });
        sql += colDefs.join(',\n');
        sql += '\n);\n\n';
        
        table.rows.forEach(row => {
          const cols = table.columns.map(c => c.name).join(', ');
          const vals = table.columns.map(c => `'${row[c.name] || ''}'`).join(', ');
          sql += `INSERT INTO ${table.name} (${cols}) VALUES (${vals});\n`;
        });
        sql += '\n';
      });
      
      const blob = new Blob([sql], { type: 'text/sql' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'database.sql';
      a.click();
    }
  };

  const loadSampleUniversity = () => {
    const sql = `
      CREATE TABLE STUDENT (student_id VARCHAR(10) PRIMARY KEY, first_name VARCHAR(50) NOT NULL, last_name VARCHAR(50) NOT NULL, email VARCHAR(100) UNIQUE NOT NULL, enrollment_date DATE);
      CREATE TABLE DEPARTMENT (department_id VARCHAR(10) PRIMARY KEY, department_name VARCHAR(100) NOT NULL, location VARCHAR(50));
      CREATE TABLE COURSE (course_id VARCHAR(10) PRIMARY KEY, course_name VARCHAR(100) NOT NULL, credits INTEGER, department_id VARCHAR(10) REFERENCES DEPARTMENT(department_id));
      CREATE TABLE INSTRUCTOR (instructor_id VARCHAR(10) PRIMARY KEY, first_name VARCHAR(50) NOT NULL, last_name VARCHAR(50) NOT NULL, department_id VARCHAR(10) REFERENCES DEPARTMENT(department_id));
      CREATE TABLE ENROLLMENT (enrollment_id INTEGER PRIMARY KEY, student_id VARCHAR(10) REFERENCES STUDENT(student_id), course_id VARCHAR(10) REFERENCES COURSE(course_id), enrollment_date DATE, grade CHAR(2));
      CREATE TABLE TEACHES (instructor_id VARCHAR(10) REFERENCES INSTRUCTOR(instructor_id), course_id VARCHAR(10) REFERENCES COURSE(course_id), semester VARCHAR(20), PRIMARY KEY (instructor_id, course_id, semester));
      INSERT INTO STUDENT (student_id, first_name, last_name, email, enrollment_date) VALUES ('STU001', 'John', 'Doe', 'john@univ.edu', '2024-01-15');
      INSERT INTO STUDENT (student_id, first_name, last_name, email, enrollment_date) VALUES ('STU002', 'Jane', 'Smith', 'jane@univ.edu', '2024-01-15');
      INSERT INTO DEPARTMENT (department_id, department_name, location) VALUES ('CS', 'Computer Science', 'Building A');
      INSERT INTO DEPARTMENT (department_id, department_name, location) VALUES ('MATH', 'Mathematics', 'Building B');
      INSERT INTO COURSE (course_id, course_name, credits, department_id) VALUES ('CS101', 'Intro to Programming', 3, 'CS');
      INSERT INTO COURSE (course_id, course_name, credits, department_id) VALUES ('MATH201', 'Calculus II', 4, 'MATH');
      INSERT INTO INSTRUCTOR (instructor_id, first_name, last_name, department_id) VALUES ('INST001', 'Alice', 'Johnson', 'CS');
      INSERT INTO INSTRUCTOR (instructor_id, first_name, last_name, department_id) VALUES ('INST002', 'Bob', 'Williams', 'MATH');
      INSERT INTO ENROLLMENT (enrollment_id, student_id, course_id, enrollment_date, grade) VALUES (1, 'STU001', 'CS101', '2024-01-20', 'A');
      INSERT INTO ENROLLMENT (enrollment_id, student_id, course_id, enrollment_date, grade) VALUES (2, 'STU002', 'MATH201', '2024-01-20', 'B+');
      INSERT INTO TEACHES (instructor_id, course_id, semester) VALUES ('INST001', 'CS101', 'Fall 2024');
      INSERT INTO TEACHES (instructor_id, course_id, semester) VALUES ('INST002', 'MATH201', 'Fall 2024');
    `;
    db.loadFromSQL(sql);
    refreshER();
    setResult({ columns: [], rows: [], message: 'University database loaded!' });
  };

  const tables = db.getAllTables();
  const { entities, relationships } = erData;

  // Entity Box Component
  const EntityBox = ({ entity }: { entity: Entity }) => {
    const isHighlighted = highlightTable === entity.id;
    return (
      <div 
        className={`absolute transition-all duration-300 cursor-pointer ${isHighlighted ? 'scale-105 z-50' : ''}`}
        style={{ left: entity.x, top: entity.y }}
        onMouseEnter={() => setHighlightTable(entity.id)}
        onMouseLeave={() => setHighlightTable(null)}
      >
        <div className={`bg-white border-2 rounded-lg shadow-lg overflow-hidden min-w-[180px] ${isHighlighted ? 'border-blue-600 ring-4 ring-blue-200' : 'border-blue-500'}`}>
          <div className="bg-blue-500 text-white px-3 py-2 font-bold text-center">{entity.name}</div>
          <div className="p-2 space-y-1">
            {entity.attributes.map(attr => (
              <div key={attr.id} className="flex items-center gap-2 text-sm">
                <span className="text-slate-600">
                  {attr.isPrimaryKey && <span className="text-amber-600 font-bold">🔑 </span>}
                  {attr.isForeignKey && <span className="text-purple-600">🔗 </span>}
                </span>
                <span>{attr.name}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  };

  // Relationship Line Component
  const RelationshipLine = ({ rel }: { rel: Relationship }) => {
    const source = entities.find(e => e.name === rel.sourceEntity);
    const target = entities.find(e => e.name === rel.targetEntity);
    if (!source || !target) return null;
    
    const midX = (source.x + target.x) / 2 + 90;
    const midY = (source.y + target.y) / 2;
    
    return (
      <svg className="absolute top-0 left-0 w-full h-full pointer-events-none" style={{ zIndex: 0 }}>
        <path
          d={`M ${source.x + 180} ${source.y + 40} Q ${midX} ${source.y + 40}, ${midX} ${midY} Q ${midX} ${target.y + 40}, ${target.x} ${target.y + 40}`}
          fill="none"
          stroke="#6b7280"
          strokeWidth="2"
          strokeDasharray={rel.participation === 'total' ? "none" : "5,5"}
        />
        <rect x={midX - 30} y={midY - 12} width="60" height="24" fill="white" stroke="#6b7280" rx="4" />
        <text x={midX} y={midY + 4} textAnchor="middle" fontSize="9" fill="#374151">{rel.cardinality}</text>
      </svg>
    );
  };

  // Relational Table Component
  const RelationalTableBox = ({ table, index }: { table: Table; index: number }) => {
    const isHighlighted = highlightTable === table.id;
    const baseX = 520;
    const baseY = 80;
    const spacing = 200;
    const cols = 2;
    const row = Math.floor(index / cols);
    const col = index % cols;
    const pos = { x: baseX + col * spacing, y: baseY + row * spacing };
    
    return (
      <div 
        className={`absolute transition-all duration-300 cursor-pointer ${isHighlighted ? 'scale-105 z-50' : ''}`}
        style={{ left: pos.x, top: pos.y }}
        onMouseEnter={() => setHighlightTable(table.id)}
        onMouseLeave={() => setHighlightTable(null)}
      >
        <div className={`bg-white border-2 rounded-lg shadow-lg overflow-hidden min-w-[200px] ${isHighlighted ? 'border-emerald-600 ring-4 ring-emerald-200' : 'border-emerald-500'}`}>
          <div className="bg-emerald-500 text-white px-3 py-2 font-bold text-center">{table.name}</div>
          <div className="p-0">
            <table className="w-full text-sm">
              <thead className="bg-emerald-50">
                <tr>
                  <th className="px-2 py-1 text-left text-xs font-semibold text-emerald-700">Column</th>
                  <th className="px-2 py-1 text-left text-xs font-semibold text-emerald-700">Type</th>
                  <th className="px-2 py-1 text-center text-xs font-semibold text-emerald-700">Key</th>
                </tr>
              </thead>
              <tbody>
                {table.columns.map((col, i) => (
                  <tr key={col.name} className={i % 2 === 0 ? "bg-white" : "bg-slate-50"}>
                    <td className="px-2 py-1 border-t border-slate-200 font-mono text-xs">{col.name}</td>
                    <td className="px-2 py-1 border-t border-slate-200 text-xs text-slate-500">{col.type}</td>
                    <td className="px-2 py-1 border-t border-slate-200 text-center">
                      {col.isPrimaryKey && <span className="text-amber-600 text-xs font-bold">PK</span>}
                      {col.isForeignKey && <span className="text-purple-600 text-xs font-bold ml-1">FK</span>}
                      {col.isUnique && !col.isPrimaryKey && <span className="text-blue-600 text-xs ml-1">UQ</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  };

  // Mapping Lines Component
  const MappingLines = () => {
    return (
      <svg className="absolute top-0 left-0 w-full h-full pointer-events-none" style={{ zIndex: 10 }}>
        {entities.map((entity) => {
          const tableIdx = tables.findIndex(t => t.id === entity.id);
          if (tableIdx === -1) return null;
          
          const baseX = 520;
          const baseY = 80;
          const spacing = 200;
          const cols = 2;
          const row = Math.floor(tableIdx / cols);
          const col = tableIdx % cols;
          const tablePos = { x: baseX + col * spacing, y: baseY + row * spacing };
          
          const startX = entity.x + 180;
          const startY = entity.y + 40;
          const endX = tablePos.x;
          const endY = tablePos.y + 30;
          const midX = (startX + endX) / 2;
          const midY = Math.min(startY, endY);
          
          return (
            <g key={entity.id}>
              <path
                d={`M ${startX} ${startY} C ${midX} ${startY}, ${midX} ${endY}, ${endX} ${endY}`}
                fill="none"
                stroke="#3b82f6"
                strokeWidth="2"
                strokeDasharray="6,4"
                opacity="0.6"
              />
              <rect x={midX - 35} y={midY - 10} width="70" height="20" fill="white" stroke="#3b82f6" rx="10" />
              <text x={midX} y={midY + 4} textAnchor="middle" fontSize="9" fill="#3b82f6" fontWeight="600">Maps to</text>
            </g>
          );
        })}
      </svg>
    );
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-blue-50 to-slate-100 p-4">
      <div className="max-w-[1800px] mx-auto">
        {/* Header */}
        <div className="text-center mb-4">
          <h1 className="text-3xl font-bold text-slate-800 mb-2">ER Model to Relational Mapping</h1>
          <p className="text-slate-600">Design your database, visualize ER diagrams, execute SQL queries</p>
        </div>

        {/* Controls */}
        <div className="bg-white rounded-lg shadow-md p-4 mb-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-4">
              {/* View Mode */}
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold text-slate-600">View:</span>
                <div className="flex rounded-lg overflow-hidden border border-slate-300">
                  <button onClick={() => setViewMode('both')} className={`px-4 py-2 text-sm font-medium ${viewMode === 'both' ? 'bg-blue-500 text-white' : 'bg-white text-slate-600'}`}>Both</button>
                  <button onClick={() => setViewMode('er')} className={`px-4 py-2 text-sm font-medium border-l border-slate-300 ${viewMode === 'er' ? 'bg-blue-500 text-white' : 'bg-white text-slate-600'}`}>ER</button>
                  <button onClick={() => setViewMode('relational')} className={`px-4 py-2 text-sm font-medium border-l border-slate-300 ${viewMode === 'relational' ? 'bg-emerald-500 text-white' : 'bg-white text-slate-600'}`}>Relational</button>
                </div>
              </div>

              {/* Database Actions */}
              <div className="flex items-center gap-2">
                <button onClick={loadSampleUniversity} className="px-3 py-2 bg-amber-500 hover:bg-amber-600 text-white text-sm font-medium rounded-lg">Load Sample University DB</button>
                <button onClick={() => setShowImportModal(true)} className="px-3 py-2 bg-blue-500 hover:bg-blue-600 text-white text-sm font-medium rounded-lg">Import</button>
                <div className="relative group">
                  <button className="px-3 py-2 bg-emerald-500 hover:bg-emerald-600 text-white text-sm font-medium rounded-lg">Export ▾</button>
                  <div className="absolute top-full left-0 mt-1 bg-white border border-slate-200 rounded-lg shadow-lg opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all z-50">
                    <button onClick={() => exportDatabase('sql')} className="block w-full px-4 py-2 text-left text-sm hover:bg-slate-50">Export as SQL</button>
                    <button onClick={() => exportDatabase('json')} className="block w-full px-4 py-2 text-left text-sm hover:bg-slate-50">Export as JSON</button>
                  </div>
                </div>
                <input ref={fileInputRef} type="file" accept=".sql,.json" className="hidden" onChange={handleFileUpload} />
              </div>
            </div>

            {/* Legend */}
            <div className="flex flex-wrap gap-3 text-xs">
              <span className="flex items-center gap-1"><span className="w-3 h-3 bg-amber-500 rounded"></span> PK</span>
              <span className="flex items-center gap-1"><span className="w-3 h-3 bg-purple-500 rounded"></span> FK</span>
              <span className="flex items-center gap-1"><span className="w-3 h-3 bg-blue-500 rounded"></span> UQ</span>
            </div>
          </div>
        </div>

        {/* Main Grid */}
        <div className="grid grid-cols-1 xl:grid-cols-4 gap-4">
          {/* Visualization */}
          <div className={viewMode === 'both' ? 'xl:col-span-3' : 'xl:col-span-4'}>
            <div className="relative bg-white rounded-xl shadow-xl overflow-hidden" style={{ height: viewMode === 'both' ? '750px' : '550px' }}>
              {/* ER Model */}
              {viewMode !== 'relational' && (
                <>
                  <div className="absolute top-4 left-4 z-20">
                    <h2 className="text-xl font-bold text-blue-700">ER Model (Conceptual)</h2>
                    <p className="text-sm text-slate-500">Entities & Relationships</p>
                  </div>
                  <div className="absolute" style={{ top: '80px', left: '20px', right: viewMode === 'both' ? '480px' : '20px', bottom: '20px' }}>
                    {entities.length === 0 ? (
                      <div className="flex items-center justify-center h-full text-slate-400">
                        <div className="text-center">
                          <p className="text-lg">No entities yet</p>
                          <p className="text-sm">Create tables using SQL or import a database</p>
                        </div>
                      </div>
                    ) : (
                      <>
                        {entities.map(entity => <EntityBox key={entity.id} entity={entity} />)}
                        {relationships.map(rel => <RelationshipLine key={rel.id} rel={rel} />)}
                      </>
                    )}
                  </div>
                </>
              )}

              {/* Relational Model */}
              {viewMode !== 'er' && (
                <>
                  <div className={`absolute top-4 ${viewMode === 'both' ? 'right-4' : 'left-4'} z-20`}>
                    <h2 className="text-xl font-bold text-emerald-700">Relational Model (Logical)</h2>
                    <p className="text-sm text-slate-500">Tables & Constraints</p>
                  </div>
                  {viewMode === 'both' && (
                    <div className="absolute top-1/2 left-4 right-4 border-t-2 border-dashed border-slate-300">
                      <span className="absolute left-1/2 -translate-x-1/2 -top-3 bg-white px-4 text-slate-400 font-semibold">MAPPING ↓</span>
                    </div>
                  )}
                  <div className="absolute" style={{ top: viewMode === 'both' ? '400px' : '80px', left: viewMode === 'both' ? '520px' : '20px', right: '20px', bottom: '20px' }}>
                    {tables.length === 0 ? (
                      <div className="flex items-center justify-center h-full text-slate-400">
                        <div className="text-center">
                          <p className="text-lg">No tables yet</p>
                          <p className="text-sm">Create tables using SQL or import a database</p>
                        </div>
                      </div>
                    ) : (
                      tables.map((table, idx) => <RelationalTableBox key={table.id} table={table} index={idx} />)
                    )}
                  </div>
                </>
              )}

              {viewMode === 'both' && entities.length > 0 && tables.length > 0 && <MappingLines />}
            </div>
          </div>

          {/* Side Panel */}
          <div className="xl:col-span-1 space-y-4">
            {/* SQL Query */}
            <div className="bg-white rounded-xl shadow-lg p-4">
              <h3 className="font-bold text-lg text-slate-800 mb-3">SQL Query Executor</h3>
              <textarea
                value={query}
                onChange={e => setQuery(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter' && e.ctrlKey) executeQuery(); }}
                placeholder="Enter SQL query... (Ctrl+Enter to execute)"
                className="w-full p-3 border border-slate-300 rounded-lg font-mono text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                rows={4}
              />
              <button onClick={executeQuery} className="w-full mt-2 bg-blue-500 hover:bg-blue-600 text-white font-semibold py-2 rounded-lg">Execute</button>
              
              <div className="mt-3 flex flex-wrap gap-1">
                <button onClick={() => { setQuery('SHOW TABLES'); executeQuery(); }} className="text-xs bg-slate-100 px-2 py-1 rounded">SHOW TABLES</button>
                <button onClick={() => { setQuery('SELECT * FROM table_name'); }} className="text-xs bg-slate-100 px-2 py-1 rounded">SELECT</button>
                <button onClick={() => { setQuery('CREATE TABLE users (id INT PRIMARY KEY, name VARCHAR(50))'); }} className="text-xs bg-slate-100 px-2 py-1 rounded">CREATE</button>
                <button onClick={() => { setQuery('INSERT INTO users (id, name) VALUES (1, \'John\')'); }} className="text-xs bg-slate-100 px-2 py-1 rounded">INSERT</button>
              </div>

              {error && <div className="mt-3 p-2 bg-red-50 border border-red-200 rounded-lg text-sm text-red-600">{error}</div>}
              
              {result && (
                <div className="mt-3">
                  {result.message && !result.columns.length && <p className="text-sm text-emerald-600 mb-2">{result.message}</p>}
                  {result.columns.length > 0 && (
                    <>
                      <p className="text-xs text-slate-500 mb-1">{result.rows.length} row(s)</p>
                      <div className="overflow-x-auto border border-slate-200 rounded-lg">
                        <table className="w-full text-xs">
                          <thead className="bg-slate-100">
                            <tr>{result.columns.map((c, i) => <th key={i} className="px-2 py-1 text-left font-semibold">{c}</th>)}</tr>
                          </thead>
                          <tbody>
                            {result.rows.map((row, rowIdx) => (
                              <tr key={rowIdx} className={rowIdx % 2 === 0 ? 'bg-white' : 'bg-slate-50'}>
                                {result.columns.map((c, colIdx) => <td key={colIdx} className="px-2 py-1">{row[c]}</td>)}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Tabs */}
            <div className="bg-white rounded-xl shadow-lg overflow-hidden">
              <div className="flex border-b border-slate-200">
                <button onClick={() => setActiveTab('schema')} className={`flex-1 px-3 py-2 text-sm font-medium ${activeTab === 'schema' ? 'bg-blue-500 text-white' : 'text-slate-600'}`}>Schema</button>
                <button onClick={() => setActiveTab('rules')} className={`flex-1 px-3 py-2 text-sm font-medium ${activeTab === 'rules' ? 'bg-blue-500 text-white' : 'text-slate-600'}`}>Rules</button>
                <button onClick={() => setActiveTab('notes')} className={`flex-1 px-3 py-2 text-sm font-medium ${activeTab === 'notes' ? 'bg-blue-500 text-white' : 'text-slate-600'}`}>Notes</button>
              </div>
              <div className="p-4 max-h-[350px] overflow-y-auto">
                {activeTab === 'schema' && (
                  <div className="space-y-2">
                    <p className="text-sm font-semibold text-slate-600">Current Tables:</p>
                    {tables.length === 0 ? (
                      <p className="text-xs text-slate-400">No tables in database</p>
                    ) : (
                      tables.map(t => (
                        <div key={t.id} className="bg-slate-50 rounded p-2 text-xs">
                          <div className="font-semibold">{t.name}</div>
                          <div className="text-slate-500">{t.columns.length} columns, {t.rows.length} rows</div>
                        </div>
                      ))
                    )}
                  </div>
                )}
                {activeTab === 'rules' && (
                  <div className="space-y-3 text-xs">
                    <div className="bg-blue-50 rounded p-2 border border-blue-200">
                      <p className="font-bold text-blue-700">Entity → Table</p>
                      <p className="text-slate-600">Each entity becomes a table</p>
                    </div>
                    <div className="bg-purple-50 rounded p-2 border border-purple-200">
                      <p className="font-bold text-purple-700">Attribute → Column</p>
                      <p className="text-slate-600">Simple attributes map directly</p>
                    </div>
                    <div className="bg-amber-50 rounded p-2 border border-amber-200">
                      <p className="font-bold text-amber-700">PK → PRIMARY KEY</p>
                      <p className="text-slate-600">Primary key becomes PK constraint</p>
                    </div>
                    <div className="bg-emerald-50 rounded p-2 border border-emerald-200">
                      <p className="font-bold text-emerald-700">Relationship → FK</p>
                      <p className="text-slate-600">1:N: FK on N side. M:N: junction table</p>
                    </div>
                  </div>
                )}
                {activeTab === 'notes' && (
                  <div className="space-y-3 text-xs">
                    <p className="text-slate-600"><strong>ER Model:</strong> Conceptual view with entities, attributes, and relationships.</p>
                    <p className="text-slate-600"><strong>Relational:</strong> Logical implementation with tables, rows, columns.</p>
                    <p className="text-slate-600">Use the query executor to create tables, insert data, and run queries on your custom database!</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Import Modal */}
        {showImportModal && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
            <div className="bg-white rounded-xl p-6 w-full max-w-lg">
              <h3 className="text-xl font-bold mb-4">Import Database</h3>
              <div className="flex gap-4 mb-4">
                <button onClick={() => setImportType('sql')} className={`px-4 py-2 rounded-lg ${importType === 'sql' ? 'bg-blue-500 text-white' : 'bg-slate-100'}`}>SQL</button>
                <button onClick={() => setImportType('json')} className={`px-4 py-2 rounded-lg ${importType === 'json' ? 'bg-blue-500 text-white' : 'bg-slate-100'}`}>JSON</button>
              </div>
              <textarea
                value={importText}
                onChange={e => setImportText(e.target.value)}
                placeholder={importType === 'sql' ? 'CREATE TABLE...' : '{"tables": [...]}'}
                className="w-full h-40 p-3 border border-slate-300 rounded-lg font-mono text-sm"
              />
              <div className="flex gap-2 mt-4">
                <button onClick={() => {
                  if (importType === 'sql') {
                    const res = db.loadFromSQL(importText);
                    setResult(res);
                  } else {
                    db.loadFromJSON(importText);
                    setResult({ columns: [], rows: [], message: 'JSON imported!' });
                  }
                  refreshER();
                  setShowImportModal(false);
                  setImportText('');
                }} className="px-4 py-2 bg-blue-500 text-white rounded-lg">Import</button>
                <button onClick={() => { setShowImportModal(false); setImportText(''); }} className="px-4 py-2 bg-slate-200 rounded-lg">Cancel</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
